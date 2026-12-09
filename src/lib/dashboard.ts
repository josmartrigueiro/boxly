import * as Sentry from "@sentry/tanstackstart-react";
import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";

import { db } from "#/db";
import {
	products,
	purchaseOrders,
	salesOrders,
	stockMovements,
} from "#/db/schema";
import { requireAuth } from "#/lib/auth-middleware";
import { computeChargesTotal } from "#/lib/purchase-order-totals";
import { getSaleFinancials } from "#/lib/sales-financials";

export const dashboardQueryKey = (input: DashboardInput) =>
	["dashboard", input] as const;

const dashboardInputSchema = z.object({
	/** Today in the user's timezone, YYYY-MM-DD. */
	today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	days: z.coerce.number().int().min(1).max(365),
	lowStockThreshold: z.coerce.number().int().min(1).default(5),
	staleDays: z.coerce.number().int().min(7).max(365).default(60),
});

export type DashboardInput = z.infer<typeof dashboardInputSchema>;

/** Adds `delta` days to a YYYY-MM-DD string (calendar math, no timezone). */
function shiftDay(day: string, delta: number) {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + delta);
	return date.toISOString().slice(0, 10);
}

function dayOf(value: Date | string) {
	return new Date(value).toISOString().slice(0, 10);
}

type PeriodTotals = {
	revenue: number;
	net: number;
	profit: number;
	orders: number;
	units: number;
};

/**
 * Tudo que a página inicial mostra, numa chamada só: vendas do período
 * (comparadas com o período anterior), estoque, compras e alertas.
 */
export const getDashboard = createServerFn({ method: "GET" })
	.middleware([requireAuth])
	.inputValidator(dashboardInputSchema)
	.handler(({ data }) =>
		Sentry.startSpan({ name: "Carregar dashboard" }, async () => {
			const lastDay = data.today;
			const firstDay = shiftDay(lastDay, -(data.days - 1));
			const previousFirstDay = shiftDay(firstDay, -data.days);
			const staleSince = new Date(
				`${shiftDay(lastDay, -data.staleDays)}T00:00:00Z`,
			);

			const [sales, productRows, purchases, recentSaleMovements] =
				await Promise.all([
					db.query.salesOrders.findMany({
						where: and(
							eq(salesOrders.status, "completed"),
							gte(
								salesOrders.orderDate,
								new Date(`${previousFirstDay}T00:00:00Z`),
							),
							lte(salesOrders.orderDate, new Date(`${lastDay}T23:59:59Z`)),
						),
						with: { items: true },
					}),
					db
						.select({
							id: products.id,
							sku: products.sku,
							name: products.name,
							category: products.category,
							quantity: products.quantity,
							unitCost: products.unitCost,
							salePrice: products.salePrice,
							createdAt: products.createdAt,
							status: products.status,
						})
						.from(products),
					db.query.purchaseOrders.findMany({
						orderBy: [desc(purchaseOrders.orderDate)],
						with: {
							supplier: { columns: { name: true } },
							charges: true,
						},
						columns: {
							id: true,
							orderDate: true,
							productsValue: true,
							itemsCount: true,
							status: true,
						},
					}),
					db
						.selectDistinct({ productId: stockMovements.productId })
						.from(stockMovements)
						.where(
							and(
								eq(stockMovements.type, "saida"),
								gte(stockMovements.date, staleSince),
							),
						),
				]);

			// ---- Vendas -------------------------------------------------
			const emptyTotals = (): PeriodTotals => ({
				revenue: 0,
				net: 0,
				profit: 0,
				orders: 0,
				units: 0,
			});
			const current = emptyTotals();
			const previous = emptyTotals();
			const daily = new Map<string, { revenue: number; orders: number }>();
			for (let i = 0; i < data.days; i++) {
				daily.set(shiftDay(firstDay, i), { revenue: 0, orders: 0 });
			}
			const byProduct = new Map<
				string,
				{ name: string; quantity: number; revenue: number }
			>();
			const byChannel = new Map<string, number>();

			for (const order of sales) {
				const day = dayOf(order.orderDate);
				const isCurrent = day >= firstDay && day <= lastDay;
				const target = isCurrent ? current : previous;
				const financials = getSaleFinancials(order);
				target.revenue += financials.total;
				target.net += financials.net;
				target.profit += financials.profit;
				target.orders += 1;
				target.units += order.items.reduce(
					(sum, item) => sum + item.quantity,
					0,
				);
				if (!isCurrent) continue;

				const bucket = daily.get(day);
				if (bucket) {
					bucket.revenue += financials.total;
					bucket.orders += 1;
				}
				byChannel.set(
					order.channel,
					(byChannel.get(order.channel) ?? 0) + financials.total,
				);
				for (const item of order.items) {
					const key = item.productId ?? item.productName;
					const entry = byProduct.get(key) ?? {
						name: item.productName,
						quantity: 0,
						revenue: 0,
					};
					entry.quantity += item.quantity;
					entry.revenue += item.quantity * Number(item.unitPrice);
					byProduct.set(key, entry);
				}
			}

			// ---- Estoque ------------------------------------------------
			const active = productRows.filter((p) => p.status === "active");
			const inStock = active.filter((p) => p.quantity > 0);
			const soldRecently = new Set(
				recentSaleMovements.map((row) => row.productId),
			);
			const byCategory = new Map<string, { value: number; units: number }>();
			let stockCost = 0;
			let stockSaleValue = 0;
			let stockUnits = 0;
			for (const product of inStock) {
				const cost = product.quantity * Number(product.unitCost);
				stockCost += cost;
				stockSaleValue += product.quantity * Number(product.salePrice);
				stockUnits += product.quantity;
				const entry = byCategory.get(product.category) ?? {
					value: 0,
					units: 0,
				};
				entry.value += cost;
				entry.units += product.quantity;
				byCategory.set(product.category, entry);
			}

			const lowStock = inStock
				.filter((p) => p.quantity <= data.lowStockThreshold)
				.sort(
					(a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name),
				);

			// Parados: com estoque, cadastrados há mais tempo que a janela e
			// sem nenhuma saída nela.
			const stale = inStock
				.filter(
					(p) => new Date(p.createdAt) < staleSince && !soldRecently.has(p.id),
				)
				.map((p) => ({ ...p, value: p.quantity * Number(p.unitCost) }))
				.sort((a, b) => b.value - a.value);

			// ---- Compras ------------------------------------------------
			let invested = 0;
			let purchaseCount = 0;
			for (const order of purchases) {
				if (order.status === "cancelled") continue;
				const day = dayOf(order.orderDate);
				if (day < firstDay || day > lastDay) continue;
				const productsValue = Number(order.productsValue);
				invested +=
					productsValue + computeChargesTotal(order.charges, productsValue);
				purchaseCount += 1;
			}

			return {
				period: { firstDay, lastDay, days: data.days },
				sales: {
					current,
					previous,
					averageTicket:
						current.orders > 0 ? current.revenue / current.orders : 0,
					daily: [...daily.entries()].map(([day, value]) => ({
						day,
						...value,
					})),
					topProducts: [...byProduct.values()]
						.sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
						.slice(0, 5),
					byChannel: [...byChannel.entries()]
						.map(([channel, revenue]) => ({ channel, revenue }))
						.sort((a, b) => b.revenue - a.revenue),
				},
				stock: {
					products: active.length,
					inStock: inStock.length,
					out: active.filter((p) => p.quantity <= 0).length,
					units: stockUnits,
					cost: stockCost,
					saleValue: stockSaleValue,
					byCategory: [...byCategory.entries()]
						.map(([category, value]) => ({ category, ...value }))
						.sort((a, b) => b.value - a.value),
					lowStock: {
						count: lowStock.length,
						items: lowStock.slice(0, 6).map((p) => ({
							id: p.id,
							sku: p.sku,
							name: p.name,
							quantity: p.quantity,
						})),
					},
					stale: {
						days: data.staleDays,
						count: stale.length,
						value: stale.reduce((sum, p) => sum + p.value, 0),
						items: stale.slice(0, 5).map((p) => ({
							id: p.id,
							sku: p.sku,
							name: p.name,
							quantity: p.quantity,
							value: p.value,
						})),
					},
				},
				purchases: {
					invested,
					count: purchaseCount,
					recent: purchases.slice(0, 5).map((order) => {
						const productsValue = Number(order.productsValue);
						return {
							id: order.id,
							supplier: order.supplier.name,
							orderDate: order.orderDate,
							itemsCount: order.itemsCount,
							status: order.status,
							total:
								productsValue +
								computeChargesTotal(order.charges, productsValue),
						};
					}),
				},
			};
		}),
	);
