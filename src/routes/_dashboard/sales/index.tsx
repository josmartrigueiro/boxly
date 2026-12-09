import { getLocalTimeZone, today } from "@internationalized/date";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
	DollarSign,
	Package,
	Plus,
	Receipt,
	ShoppingCart,
	TrendingUp,
	Trophy,
	Wallet,
} from "lucide-react";
import { useMemo } from "react";
import { z } from "zod";

import { AppHeader } from "@/components/app-header";
import { MetricCard } from "@/components/metric-card";
import {
	type SalesOrderListItem,
	SalesOrdersTable,
} from "@/components/sales/sales-orders-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getSaleFinancials } from "@/lib/sales-financials";
import { listSalesOrders, salesOrdersQueryKey } from "@/lib/sales-orders";
import { cn } from "@/lib/utils";

const PERIODS = [
	{ value: "today", label: "Hoje" },
	{ value: "24h", label: "Últimas 24h" },
	{ value: "7d", label: "7 dias" },
	{ value: "30d", label: "30 dias" },
	{ value: "all", label: "Tudo" },
] as const;

type Period = (typeof PERIODS)[number]["value"];

const salesSearchSchema = z.object({
	period: z
		.enum(["today", "24h", "7d", "30d", "all"])
		.catch("today")
		.default("today"),
});

export const Route = createFileRoute("/_dashboard/sales/")({
	validateSearch: salesSearchSchema,
	component: SalesPage,
});

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
	style: "currency",
	currency: "BRL",
});

const CHANNEL_LABELS = {
	tiktok: "TikTok",
	whatsapp: "WhatsApp",
	instagram: "Instagram",
} as const;

/** The sale's day as YYYY-MM-DD (orderDate is stored as UTC midnight). */
function saleDay(order: SalesOrderListItem) {
	return new Date(order.orderDate).toISOString().slice(0, 10);
}

/**
 * "Hoje", "7 dias" and "30 dias" use the sale date (the day picked on the
 * form, counting today). "Últimas 24h" uses the moment the sale was
 * registered, so it rolls over midnight.
 */
function filterByPeriod(orders: SalesOrderListItem[], period: Period) {
	if (period === "all") return orders;
	if (period === "24h") {
		const since = Date.now() - 24 * 60 * 60 * 1000;
		return orders.filter(
			(order) => new Date(order.createdAt).getTime() >= since,
		);
	}
	const todayDate = today(getLocalTimeZone());
	const days = period === "today" ? 1 : period === "7d" ? 7 : 30;
	const firstDay = todayDate.subtract({ days: days - 1 }).toString();
	const lastDay = todayDate.toString();
	return orders.filter((order) => {
		const day = saleDay(order);
		return day >= firstDay && day <= lastDay;
	});
}

const EMPTY_TITLES: Record<Period, string> = {
	today: "Nenhuma venda hoje ainda",
	"24h": "Nenhuma venda nas últimas 24 horas",
	"7d": "Nenhuma venda nos últimos 7 dias",
	"30d": "Nenhuma venda nos últimos 30 dias",
	all: "Nenhuma venda registrada",
};

function SalesPage() {
	const { period } = Route.useSearch();

	const { data: orders = [], isLoading } = useQuery({
		queryKey: salesOrdersQueryKey,
		queryFn: () => listSalesOrders(),
	});

	const periodOrders = useMemo(() => {
		const filtered = filterByPeriod(orders, period);
		// Newest first, by sale date and then by registration time.
		return [...filtered].sort((a, b) => {
			const byDay = saleDay(b).localeCompare(saleDay(a));
			if (byDay !== 0) return byDay;
			return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
		});
	}, [orders, period]);

	const summary = useMemo(() => {
		const completed = periodOrders.filter(
			(order) => order.status === "completed",
		);
		const totalSold = completed.reduce(
			(sum, order) => sum + Number(order.totalValue),
			0,
		);
		let netTotal = 0;
		let profitTotal = 0;
		let profitComplete = true;
		for (const order of completed) {
			const result = getSaleFinancials(order);
			netTotal += result.net;
			profitTotal += result.profit;
			if (!result.costKnown) profitComplete = false;
		}
		const unitsSold = completed.reduce(
			(sum, order) =>
				sum + order.items.reduce((acc, item) => acc + item.quantity, 0),
			0,
		);

		const byProduct = new Map<
			string,
			{ name: string; quantity: number; revenue: number }
		>();
		for (const order of completed) {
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
		const topProducts = [...byProduct.values()]
			.sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
			.slice(0, 5);

		const byChannel = new Map<keyof typeof CHANNEL_LABELS, number>();
		for (const order of completed) {
			byChannel.set(
				order.channel,
				(byChannel.get(order.channel) ?? 0) + Number(order.totalValue),
			);
		}

		return {
			count: completed.length,
			totalSold,
			netTotal,
			profitTotal,
			profitComplete,
			unitsSold,
			averageTicket: completed.length > 0 ? totalSold / completed.length : 0,
			topProducts,
			byChannel: [...byChannel.entries()].sort((a, b) => b[1] - a[1]),
		};
	}, [periodOrders]);

	const periodLabel =
		PERIODS.find((item) => item.value === period)?.label ?? "";

	return (
		<>
			<AppHeader title="Vendas">
				<Button size="sm" className="gap-2" render={<Link to="/sales/new" />}>
					<Plus className="size-4" />
					<span className="hidden xl:inline">Nova venda</span>
				</Button>
			</AppHeader>

			<div className="w-full flex-1 space-y-6 overflow-y-auto p-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<nav
						aria-label="Período"
						className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/30 p-1"
					>
						{PERIODS.map((item) => (
							<Link
								key={item.value}
								to="/sales"
								search={{ period: item.value }}
								aria-current={period === item.value ? "page" : undefined}
								className={cn(
									"rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
									period === item.value
										? "bg-background text-foreground shadow-xs"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{item.label}
							</Link>
						))}
					</nav>
					{summary.byChannel.length > 0 ? (
						<p className="text-xs text-muted-foreground">
							{summary.byChannel
								.map(
									([channel, value]) =>
										`${CHANNEL_LABELS[channel]} ${currencyFormatter.format(value)}`,
								)
								.join(" · ")}
						</p>
					) : null}
				</div>

				<div className="grid grid-cols-2 gap-4 md:grid-cols-3 2xl:grid-cols-6">
					<MetricCard
						title={`Vendido · ${periodLabel}`}
						value={currencyFormatter.format(summary.totalSold)}
						icon={DollarSign}
					/>
					<MetricCard
						title="Líquido (− impostos e taxas)"
						value={currencyFormatter.format(summary.netTotal)}
						icon={Wallet}
					/>
					<MetricCard
						title={summary.profitComplete ? "Lucro" : "Lucro (parcial)"}
						value={currencyFormatter.format(summary.profitTotal)}
						icon={TrendingUp}
					/>
					<MetricCard
						title="Nº de vendas"
						value={String(summary.count)}
						icon={ShoppingCart}
					/>
					<MetricCard
						title="Itens vendidos"
						value={String(summary.unitsSold)}
						icon={Package}
					/>
					<MetricCard
						title="Ticket médio"
						value={currencyFormatter.format(summary.averageTicket)}
						icon={Receipt}
					/>
				</div>

				<div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[1fr_20rem]">
					<SalesOrdersTable
						orders={periodOrders}
						isLoading={isLoading}
						showTime={period !== "30d" && period !== "all"}
						emptyTitle={EMPTY_TITLES[period]}
						emptyDescription={
							period === "all"
								? undefined
								: "As vendas registradas no período aparecem aqui. Para ver as anteriores, troque o período acima."
						}
						emptyAction={
							<Button size="sm" render={<Link to="/sales/new" />}>
								<Plus className="size-4" />
								Nova venda
							</Button>
						}
					/>

					<Card className="w-full gap-0 shadow-xs">
						<CardHeader>
							<div className="flex items-center gap-2">
								<span className="rounded-md border border-border/60 p-1.5">
									<Trophy className="size-4 text-muted-foreground" />
								</span>
								<CardTitle className="text-sm font-medium text-muted-foreground">
									Mais vendidos · {periodLabel}
								</CardTitle>
							</div>
						</CardHeader>
						<CardContent className="mt-4">
							{summary.topProducts.length === 0 ? (
								<p className="py-6 text-center text-sm text-muted-foreground">
									Nada vendido no período.
								</p>
							) : (
								<ol className="space-y-3">
									{summary.topProducts.map((product, index) => (
										<li
											key={product.name}
											className="flex items-start justify-between gap-3"
										>
											<div className="flex min-w-0 items-start gap-2">
												<span className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
													{index + 1}.
												</span>
												<span className="line-clamp-2 text-sm text-foreground">
													{product.name}
												</span>
											</div>
											<div className="shrink-0 text-right font-mono text-xs tabular-nums">
												<p className="font-semibold text-foreground">
													{product.quantity} un.
												</p>
												<p className="text-muted-foreground">
													{currencyFormatter.format(product.revenue)}
												</p>
											</div>
										</li>
									))}
								</ol>
							)}
						</CardContent>
					</Card>
				</div>
			</div>
		</>
	);
}
