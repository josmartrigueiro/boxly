import { getLocalTimeZone, today } from "@internationalized/date";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
	AlertTriangle,
	ArrowDownRight,
	ArrowUpRight,
	ClipboardList,
	Clock3,
	type LucideIcon,
	Minus,
	Plus,
	ShoppingCart,
	Trophy,
} from "lucide-react";
import { useMemo, useState } from "react";
import { z } from "zod";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useLowStockThreshold } from "@/hooks/use-low-stock-threshold";
import { dashboardQueryKey, getDashboard } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

const PERIODS = [
	{ value: 7, label: "7 dias" },
	{ value: 30, label: "30 dias" },
	{ value: 90, label: "90 dias" },
] as const;

const dashboardSearchSchema = z.object({
	days: z.coerce
		.number()
		.refine((value) => PERIODS.some((period) => period.value === value))
		.catch(30)
		.default(30),
});

export const Route = createFileRoute("/_dashboard/")({
	validateSearch: dashboardSearchSchema,
	component: DashboardIndex,
});

const currency = new Intl.NumberFormat("pt-BR", {
	style: "currency",
	currency: "BRL",
});
const compactCurrency = new Intl.NumberFormat("pt-BR", {
	style: "currency",
	currency: "BRL",
	notation: "compact",
	maximumFractionDigits: 1,
});
const integer = new Intl.NumberFormat("pt-BR");
const dayLabel = new Intl.DateTimeFormat("pt-BR", {
	day: "2-digit",
	month: "2-digit",
	timeZone: "UTC",
});
const weekdayLabel = new Intl.DateTimeFormat("pt-BR", {
	weekday: "short",
	day: "2-digit",
	month: "short",
	timeZone: "UTC",
});

const CHANNEL_LABELS: Record<string, string> = {
	tiktok: "TikTok",
	whatsapp: "WhatsApp",
	instagram: "Instagram",
};

const PURCHASE_STATUS: Record<string, string> = {
	pending: "Pendente",
	in_transit: "Em trânsito",
	received: "Recebido",
	cancelled: "Cancelado",
};

function DashboardIndex() {
	const { days } = Route.useSearch();
	const { threshold } = useLowStockThreshold();
	const input = useMemo(
		() => ({
			today: today(getLocalTimeZone()).toString(),
			days,
			lowStockThreshold: threshold,
			staleDays: 60,
		}),
		[days, threshold],
	);
	const { data, isLoading, isFetching } = useQuery({
		queryKey: dashboardQueryKey(input),
		queryFn: () => getDashboard({ data: input }),
		placeholderData: keepPreviousData,
		staleTime: 30_000,
	});

	const periodLabel = PERIODS.find((period) => period.value === days)?.label;

	return (
		<>
			<AppHeader title="Dashboard">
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
						{PERIODS.map((period) => (
							<Link
								key={period.value}
								to="/"
								search={{ days: period.value }}
								aria-current={days === period.value ? "page" : undefined}
								className={cn(
									"rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
									days === period.value
										? "bg-background text-foreground shadow-xs"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{period.label}
							</Link>
						))}
					</nav>
					{data ? (
						<p className="text-xs text-muted-foreground">
							{dayLabel.format(new Date(`${data.period.firstDay}T00:00:00Z`))} a{" "}
							{dayLabel.format(new Date(`${data.period.lastDay}T00:00:00Z`))}
							{isFetching && !isLoading ? " · atualizando…" : ""}
						</p>
					) : null}
				</div>

				{/* KPIs de vendas, comparados com o período anterior */}
				<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
					<Kpi
						label={`Vendido · ${periodLabel}`}
						value={data ? currency.format(data.sales.current.revenue) : null}
						current={data?.sales.current.revenue}
						previous={data?.sales.previous.revenue}
					/>
					<Kpi
						label="Lucro"
						value={data ? currency.format(data.sales.current.profit) : null}
						current={data?.sales.current.profit}
						previous={data?.sales.previous.profit}
						hint="Depois de impostos, taxas e custo dos produtos"
					/>
					<Kpi
						label="Vendas"
						value={data ? integer.format(data.sales.current.orders) : null}
						current={data?.sales.current.orders}
						previous={data?.sales.previous.orders}
						hint={
							data && data.sales.current.orders > 0
								? `Ticket médio ${currency.format(data.sales.averageTicket)}`
								: undefined
						}
					/>
					<Kpi
						label="Itens vendidos"
						value={data ? integer.format(data.sales.current.units) : null}
						current={data?.sales.current.units}
						previous={data?.sales.previous.units}
					/>
				</div>

				<div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[1fr_22rem]">
					<Panel
						icon={ShoppingCart}
						title={`Vendas por dia · ${periodLabel}`}
						action={
							<Link
								to="/sales"
								search={{ period: days === 7 ? "7d" : "30d" }}
								className="text-xs font-medium text-primary hover:underline"
							>
								Ver vendas
							</Link>
						}
					>
						{data ? (
							<DailySalesChart daily={data.sales.daily} />
						) : (
							<Skeleton className="h-56 w-full" />
						)}
						{data && data.sales.byChannel.length > 0 ? (
							<p className="mt-3 text-xs text-muted-foreground">
								{data.sales.byChannel
									.map(
										(item) =>
											`${CHANNEL_LABELS[item.channel] ?? item.channel} ${currency.format(item.revenue)}`,
									)
									.join(" · ")}
							</p>
						) : null}
					</Panel>

					<Panel icon={Trophy} title={`Mais vendidos · ${periodLabel}`}>
						{!data ? (
							<ListSkeleton />
						) : data.sales.topProducts.length === 0 ? (
							<Empty>Nenhuma venda no período.</Empty>
						) : (
							<ol className="space-y-3">
								{data.sales.topProducts.map((product, index) => (
									<li
										key={product.name}
										className="flex items-start justify-between gap-3"
									>
										<div className="flex min-w-0 items-start gap-2">
											<span className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
												{index + 1}.
											</span>
											<span className="line-clamp-2 text-sm">
												{product.name}
											</span>
										</div>
										<div className="shrink-0 text-right font-mono text-xs tabular-nums">
											<p className="font-semibold">{product.quantity} un.</p>
											<p className="text-muted-foreground">
												{currency.format(product.revenue)}
											</p>
										</div>
									</li>
								))}
							</ol>
						)}
					</Panel>
				</div>

				{/* Estoque */}
				<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
					<Stat
						label="Estoque a preço de custo"
						value={data ? currency.format(data.stock.cost) : null}
						hint={
							data
								? `${integer.format(data.stock.units)} unidades em ${data.stock.inStock} produtos`
								: undefined
						}
					/>
					<Stat
						label="Estoque a preço de venda"
						value={data ? currency.format(data.stock.saleValue) : null}
						hint="Quanto entra se vender tudo pelo preço normal"
					/>
					<Stat
						label={`Investido em compras · ${periodLabel}`}
						value={data ? currency.format(data.purchases.invested) : null}
						hint={
							data
								? `${data.purchases.count} pedido(s), com frete e impostos`
								: undefined
						}
					/>
					<Stat
						label="Produtos esgotados"
						value={data ? integer.format(data.stock.out) : null}
						hint={data ? `de ${data.stock.products} cadastrados` : undefined}
						to="/inventory"
						search={{ stock: "out" }}
					/>
				</div>

				<div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
					<Panel
						icon={AlertTriangle}
						title="Acabando"
						subtitle={`Com ${threshold} un. ou menos`}
						action={
							data && data.stock.lowStock.count > 0 ? (
								<Link
									to="/inventory"
									search={{ stock: "low" }}
									className="text-xs font-medium text-primary hover:underline"
								>
									Ver {data.stock.lowStock.count}
								</Link>
							) : null
						}
					>
						{!data ? (
							<ListSkeleton />
						) : data.stock.lowStock.items.length === 0 ? (
							<Empty>Nenhum produto acabando.</Empty>
						) : (
							<ul className="space-y-2.5">
								{data.stock.lowStock.items.map((item) => (
									<ProductLine
										key={item.id}
										id={item.id}
										sku={item.sku}
										name={item.name}
										right={
											<span
												className={cn(
													"font-mono text-sm font-semibold tabular-nums",
													item.quantity <= 1 && "text-destructive",
												)}
											>
												{item.quantity} un.
											</span>
										}
									/>
								))}
							</ul>
						)}
					</Panel>

					<Panel
						icon={Clock3}
						title="Parados"
						subtitle={
							data
								? `Sem venda há ${data.stock.stale.days} dias · ${data.stock.stale.count} produtos · ${currency.format(data.stock.stale.value)} em custo`
								: undefined
						}
					>
						{!data ? (
							<ListSkeleton />
						) : data.stock.stale.items.length === 0 ? (
							<Empty>Nenhum produto parado.</Empty>
						) : (
							<ul className="space-y-2.5">
								{data.stock.stale.items.map((item) => (
									<ProductLine
										key={item.id}
										id={item.id}
										sku={item.sku}
										name={item.name}
										right={
											<div className="text-right font-mono text-xs tabular-nums">
												<p className="font-semibold">
													{currency.format(item.value)}
												</p>
												<p className="text-muted-foreground">
													{item.quantity} un.
												</p>
											</div>
										}
									/>
								))}
							</ul>
						)}
					</Panel>

					<Panel
						icon={ClipboardList}
						title="Últimos pedidos de compra"
						action={
							<Link
								to="/purchase-orders"
								className="text-xs font-medium text-primary hover:underline"
							>
								Ver todos
							</Link>
						}
					>
						{!data ? (
							<ListSkeleton />
						) : data.purchases.recent.length === 0 ? (
							<Empty>Nenhum pedido ainda.</Empty>
						) : (
							<ul className="space-y-2.5">
								{data.purchases.recent.map((order) => (
									<li
										key={order.id}
										className="flex items-start justify-between gap-3"
									>
										<Link
											to="/inventory"
											search={{ purchaseOrder: order.id }}
											className="min-w-0 hover:underline"
										>
											<p className="truncate text-sm">{order.supplier}</p>
											<p className="text-xs text-muted-foreground">
												{dayLabel.format(new Date(order.orderDate))} ·{" "}
												{PURCHASE_STATUS[order.status] ?? order.status}
											</p>
										</Link>
										<span className="shrink-0 font-mono text-sm font-semibold tabular-nums">
											{currency.format(order.total)}
										</span>
									</li>
								))}
							</ul>
						)}
					</Panel>
				</div>

				{data && data.stock.byCategory.length > 0 ? (
					<Panel
						icon={ClipboardList}
						title="Onde está o dinheiro do estoque"
						subtitle="Valor a preço de custo por linha de produto"
					>
						<CategoryBars items={data.stock.byCategory} />
					</Panel>
				) : null}
			</div>
		</>
	);
}

// ---------------------------------------------------------------------------

function Panel({
	icon: Icon,
	title,
	subtitle,
	action,
	children,
}: {
	icon: LucideIcon;
	title: string;
	subtitle?: string;
	action?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<Card className="w-full gap-0 shadow-xs">
			<CardHeader>
				<div className="flex items-start justify-between gap-3">
					<div className="flex items-center gap-2">
						<span className="rounded-md border border-border/60 p-1.5">
							<Icon className="size-4 text-muted-foreground" />
						</span>
						<div>
							<CardTitle className="text-sm font-medium text-muted-foreground">
								{title}
							</CardTitle>
							{subtitle ? (
								<p className="text-xs text-muted-foreground/80">{subtitle}</p>
							) : null}
						</div>
					</div>
					{action}
				</div>
			</CardHeader>
			<CardContent className="mt-4">{children}</CardContent>
		</Card>
	);
}

function Kpi({
	label,
	value,
	current,
	previous,
	hint,
}: {
	label: string;
	value: string | null;
	current?: number;
	previous?: number;
	hint?: string;
}) {
	let delta: { text: string; direction: "up" | "down" | "flat" } | null = null;
	if (current !== undefined && previous !== undefined) {
		if (previous === 0 && current === 0) {
			delta = null;
		} else if (previous === 0) {
			delta = { text: "novo no período", direction: "up" };
		} else {
			const change = ((current - previous) / Math.abs(previous)) * 100;
			delta = {
				text: `${change > 0 ? "+" : ""}${change.toFixed(0)}% vs. período anterior`,
				direction: Math.abs(change) < 0.5 ? "flat" : change > 0 ? "up" : "down",
			};
		}
	}
	const DeltaIcon =
		delta?.direction === "up"
			? ArrowUpRight
			: delta?.direction === "down"
				? ArrowDownRight
				: Minus;

	return (
		<Card className="w-full gap-2 p-4 shadow-none">
			<p className="text-sm text-muted-foreground">{label}</p>
			{value === null ? (
				<Skeleton className="h-8 w-28" />
			) : (
				<p className="font-mono text-2xl font-semibold tabular-nums">{value}</p>
			)}
			{delta ? (
				<p
					className={cn(
						"flex items-center gap-1 text-xs",
						delta.direction === "up" && "text-emerald-600",
						delta.direction === "down" && "text-destructive",
						delta.direction === "flat" && "text-muted-foreground",
					)}
				>
					<DeltaIcon className="size-3.5" aria-hidden />
					{delta.text}
				</p>
			) : null}
			{hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
		</Card>
	);
}

function Stat({
	label,
	value,
	hint,
	to,
	search,
}: {
	label: string;
	value: string | null;
	hint?: string;
	to?: "/inventory";
	search?: { stock: "out" | "low" };
}) {
	const body = (
		<Card
			className={cn(
				"h-full w-full gap-2 p-4 shadow-none",
				to && "transition-colors hover:bg-muted/40",
			)}
		>
			<p className="text-sm text-muted-foreground">{label}</p>
			{value === null ? (
				<Skeleton className="h-8 w-28" />
			) : (
				<p className="font-mono text-2xl font-semibold tabular-nums">{value}</p>
			)}
			{hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
		</Card>
	);
	return to ? (
		<Link to={to} search={search} className="block">
			{body}
		</Link>
	) : (
		body
	);
}

function ProductLine({
	id,
	sku,
	name,
	right,
}: {
	id: string;
	sku: string;
	name: string;
	right: React.ReactNode;
}) {
	return (
		<li className="flex items-start justify-between gap-3">
			<Link
				to="/inventory/$productId"
				params={{ productId: id }}
				className="min-w-0 hover:underline"
			>
				<p className="line-clamp-1 text-sm">{name}</p>
				<p className="font-mono text-xs text-muted-foreground">{sku}</p>
			</Link>
			<div className="shrink-0">{right}</div>
		</li>
	);
}

function Empty({ children }: { children: React.ReactNode }) {
	return (
		<p className="py-6 text-center text-sm text-muted-foreground">{children}</p>
	);
}

function ListSkeleton() {
	return (
		<div className="space-y-3">
			{["a", "b", "c", "d"].map((key) => (
				<Skeleton key={key} className="h-8 w-full" />
			))}
		</div>
	);
}

/**
 * Single-series column chart: one bar per day, brand color, rounded top,
 * square at the baseline. Hover shows the exact day, value and count.
 */
function DailySalesChart({
	daily,
}: {
	daily: Array<{ day: string; revenue: number; orders: number }>;
}) {
	const [hovered, setHovered] = useState<number | null>(null);
	const max = Math.max(...daily.map((item) => item.revenue), 0);
	const total = daily.reduce((sum, item) => sum + item.revenue, 0);
	// Round the axis top up to a "nice" number.
	const niceMax = (() => {
		if (max <= 0) return 100;
		const magnitude = 10 ** Math.floor(Math.log10(max));
		return Math.ceil(max / magnitude) * magnitude;
	})();
	const labelEvery = daily.length <= 7 ? 1 : daily.length <= 31 ? 5 : 15;
	const active = hovered !== null ? daily[hovered] : null;

	return (
		<div>
			<div className="relative flex h-56 gap-2">
				<div className="flex w-14 shrink-0 flex-col justify-between pb-5 text-right font-mono text-[10px] tabular-nums text-muted-foreground">
					<span>{compactCurrency.format(niceMax)}</span>
					<span>{compactCurrency.format(niceMax / 2)}</span>
					<span>R$ 0</span>
				</div>
				<div className="relative flex min-w-0 flex-1 flex-col">
					<div className="pointer-events-none absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between">
						<div className="border-t border-border/60" />
						<div className="border-t border-border/60" />
						<div className="border-t border-border" />
					</div>
					<div
						role="img"
						aria-label={`Vendas por dia: total ${currency.format(total)}`}
						className="relative flex flex-1 items-end gap-[2px]"
						onMouseLeave={() => setHovered(null)}
					>
						{daily.map((item, index) => {
							const height = (item.revenue / niceMax) * 100;
							return (
								<button
									key={item.day}
									type="button"
									aria-label={`${weekdayLabel.format(new Date(`${item.day}T00:00:00Z`))}: ${currency.format(item.revenue)}, ${item.orders} venda(s)`}
									onMouseEnter={() => setHovered(index)}
									onFocus={() => setHovered(index)}
									onBlur={() => setHovered(null)}
									className="group flex h-full min-w-0 flex-1 items-end justify-center outline-none"
								>
									<span
										className={cn(
											"block w-full max-w-6 rounded-t-[4px] bg-primary transition-opacity",
											item.revenue === 0 && "bg-transparent",
											hovered !== null && hovered !== index && "opacity-40",
										)}
										style={{
											height: item.revenue > 0 ? `max(${height}%, 3px)` : 0,
										}}
									/>
								</button>
							);
						})}
					</div>
					<div className="flex h-5 items-end gap-[2px] font-mono text-[10px] tabular-nums text-muted-foreground">
						{daily.map((item, index) => (
							<span key={item.day} className="min-w-0 flex-1 text-center">
								{index % labelEvery === 0 || index === daily.length - 1
									? dayLabel.format(new Date(`${item.day}T00:00:00Z`))
									: ""}
							</span>
						))}
					</div>

					{active ? (
						<div
							className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-md border border-border/60 bg-popover px-2.5 py-1.5 text-xs shadow-md"
							style={{
								left: `${((hovered ?? 0) + 0.5) * (100 / daily.length)}%`,
							}}
						>
							<p className="font-medium capitalize">
								{weekdayLabel.format(new Date(`${active.day}T00:00:00Z`))}
							</p>
							<p className="font-mono tabular-nums">
								{currency.format(active.revenue)}
							</p>
							<p className="text-muted-foreground">{active.orders} venda(s)</p>
						</div>
					) : null}
				</div>
			</div>
			{max === 0 ? (
				<p className="mt-2 text-center text-xs text-muted-foreground">
					Nenhuma venda no período ainda. Elas aparecem aqui conforme você
					registra.
				</p>
			) : null}
		</div>
	);
}

/** Horizontal bars, one series: stock value at cost per product line. */
function CategoryBars({
	items,
}: {
	items: Array<{ category: string; value: number; units: number }>;
}) {
	const [showAll, setShowAll] = useState(false);
	const visible = showAll ? items : items.slice(0, 8);
	const max = Math.max(...items.map((item) => item.value), 1);
	const total = items.reduce((sum, item) => sum + item.value, 0);

	return (
		<div className="space-y-2">
			{visible.map((item) => (
				<div
					key={item.category}
					className="grid grid-cols-[10rem_1fr_7rem] items-center gap-3"
					title={`${item.category}: ${currency.format(item.value)} · ${integer.format(item.units)} un. · ${((item.value / total) * 100).toFixed(0)}% do estoque`}
				>
					<span className="truncate text-sm">{item.category}</span>
					<div className="h-3">
						<div
							className="h-full rounded-r-[4px] bg-primary"
							style={{ width: `max(${(item.value / max) * 100}%, 2px)` }}
						/>
					</div>
					<span className="text-right font-mono text-xs tabular-nums">
						{currency.format(item.value)}
						<span className="ml-1 text-muted-foreground">
							{((item.value / total) * 100).toFixed(0)}%
						</span>
					</span>
				</div>
			))}
			{items.length > 8 ? (
				<button
					type="button"
					onClick={() => setShowAll((value) => !value)}
					className="pt-1 text-xs font-medium text-primary hover:underline"
				>
					{showAll ? "Mostrar menos" : `Ver todas as ${items.length} linhas`}
				</button>
			) : null}
		</div>
	);
}
