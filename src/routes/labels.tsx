import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import JsBarcode from "jsbarcode";
import { ArrowLeft, Loader2, Printer } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { getSession, sessionQueryKey } from "@/lib/auth-functions";
import { listProducts, productsQueryKey } from "@/lib/products";
import { cn } from "@/lib/utils";

const labelsSearchSchema = z.object({
	purchaseOrder: z.string().uuid().optional().catch(undefined),
	product: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/labels")({
	validateSearch: labelsSearchSchema,
	beforeLoad: async ({ context }) => {
		const session = await context.queryClient.fetchQuery({
			queryKey: sessionQueryKey,
			queryFn: () => getSession(),
		});
		if (!session) {
			throw redirect({ to: "/sign-in" });
		}
	},
	component: LabelsPage,
});

type LayoutKey = "a4-3x7" | "thermal-50x30";

/**
 * Sheet layouts. Measurements in millimetres. The A4 one follows the common
 * 63,5 × 38,1 mm sheet (21 per page); margins vary a little between brands,
 * so print a test on plain paper first and hold it against the sheet.
 */
const LAYOUTS: Record<
	LayoutKey,
	{
		label: string;
		page: { width: number; height: number };
		label_: { width: number; height: number };
		columns: number;
		rows: number;
		marginTop: number;
		marginLeft: number;
		gapX: number;
		gapY: number;
	}
> = {
	"a4-3x7": {
		label: "Folha A4 · 21 etiquetas (63,5 × 38,1 mm)",
		page: { width: 210, height: 297 },
		label_: { width: 63.5, height: 38.1 },
		columns: 3,
		rows: 7,
		marginTop: 15.15,
		marginLeft: 7.2,
		gapX: 2.5,
		gapY: 0,
	},
	"thermal-50x30": {
		label: "Impressora térmica · rolo 50 × 30 mm",
		page: { width: 50, height: 30 },
		label_: { width: 50, height: 30 },
		columns: 1,
		rows: 1,
		marginTop: 0,
		marginLeft: 0,
		gapX: 0,
		gapY: 0,
	},
};

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
	style: "currency",
	currency: "BRL",
});

type LabelData = { sku: string; name: string; price: number };

function Barcode({ value }: { value: string }) {
	const svgRef = useRef<SVGSVGElement>(null);

	useEffect(() => {
		const svg = svgRef.current;
		if (!svg) return;
		JsBarcode(svg, value, {
			format: "CODE128",
			displayValue: false,
			margin: 0,
			width: 2,
			height: 60,
		});
		// Let CSS size the barcode: swap the fixed pixel size for a viewBox.
		const width = svg.getAttribute("width")?.replace("px", "");
		const height = svg.getAttribute("height")?.replace("px", "");
		if (width && height) {
			svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
			svg.removeAttribute("width");
			svg.removeAttribute("height");
			svg.setAttribute("preserveAspectRatio", "none");
		}
	}, [value]);

	return <svg ref={svgRef} className="block h-full w-full" aria-hidden />;
}

function Label({ data, compact }: { data: LabelData; compact: boolean }) {
	return (
		<div
			className={cn(
				"flex h-full w-full flex-col overflow-hidden bg-white text-black",
				compact ? "gap-[0.6mm] p-[1.5mm]" : "gap-[1mm] px-[3mm] py-[2.5mm]",
			)}
		>
			<p
				className={cn(
					"line-clamp-2 font-medium leading-tight",
					compact ? "text-[6pt]" : "text-[7pt]",
				)}
			>
				{data.name}
			</p>
			{/* Quiet zone on both sides helps the webcam find the code. */}
			<div className="min-h-0 flex-1 px-[2mm]">
				<Barcode value={data.sku} />
			</div>
			<div
				className={cn(
					"flex items-baseline justify-between font-mono",
					compact ? "text-[7pt]" : "text-[8pt]",
				)}
			>
				<span className="font-bold tracking-wide">{data.sku}</span>
				<span className="font-semibold">
					{currencyFormatter.format(data.price)}
				</span>
			</div>
		</div>
	);
}

function LabelsPage() {
	const search = Route.useSearch();
	const [layoutKey, setLayoutKey] = useState<LayoutKey>("a4-3x7");
	const [skip, setSkip] = useState(0);
	const [copies, setCopies] = useState<Record<string, number>>({});

	const { data: allProducts = [], isLoading } = useQuery({
		queryKey: productsQueryKey,
		queryFn: () => listProducts(),
	});

	const products = useMemo(
		() =>
			allProducts
				.filter((product) => {
					if (search.product) return product.id === search.product;
					if (search.purchaseOrder) {
						return product.purchaseOrderId === search.purchaseOrder;
					}
					return product.status === "active" && product.quantity > 0;
				})
				.sort((a, b) => a.sku.localeCompare(b.sku)),
		[allProducts, search.product, search.purchaseOrder],
	);

	const layout = LAYOUTS[layoutKey];
	const perPage = layout.columns * layout.rows;
	const effectiveSkip = perPage > 1 ? Math.min(skip, perPage - 1) : 0;

	const labels = useMemo(() => {
		const list: LabelData[] = [];
		for (const product of products) {
			const count = copies[product.id] ?? Math.max(product.quantity, 0);
			for (let i = 0; i < count; i++) {
				list.push({
					sku: product.sku,
					name: product.name,
					price: Number(product.salePrice),
				});
			}
		}
		return list;
	}, [products, copies]);

	const slots: Array<LabelData | null> = [
		...Array.from({ length: effectiveSkip }, () => null),
		...labels,
	];
	const pages: Array<Array<LabelData | null>> = [];
	for (let i = 0; i < slots.length; i += perPage) {
		pages.push(slots.slice(i, i + perPage));
	}

	const purchaseOrderName =
		search.purchaseOrder && products[0]?.purchaseOrder
			? `Pedido de ${products[0].purchaseOrder.supplier?.name ?? "fornecedor"}`
			: null;

	return (
		<div className="min-h-svh bg-muted/40 print:bg-white">
			<style>{`
				@page { size: ${layout.page.width}mm ${layout.page.height}mm; margin: 0; }
				@media print {
					html, body { background: white !important; }
				}
			`}</style>

			<div className="mx-auto flex max-w-5xl flex-col gap-6 p-6 print:hidden">
				<Link
					to={search.purchaseOrder ? "/purchase-orders" : "/inventory"}
					className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
				>
					<ArrowLeft className="size-4" />
					Voltar
				</Link>

				<div className="flex flex-wrap items-start justify-between gap-4">
					<div>
						<h1 className="text-lg font-semibold">
							Etiquetas com código de barras
						</h1>
						<p className="text-sm text-muted-foreground">
							{purchaseOrderName ??
								(search.product
									? "Produto selecionado"
									: "Todos os produtos com estoque")}
							{" · "}
							{labels.length} etiqueta(s) em {pages.length} página(s)
						</p>
					</div>
					<Button
						type="button"
						onClick={() => window.print()}
						disabled={labels.length === 0}
					>
						<Printer className="size-4" />
						Imprimir
					</Button>
				</div>

				<div className="flex flex-wrap items-end gap-4 rounded-lg border border-border/60 bg-card p-4">
					<label className="flex flex-col gap-1 text-sm">
						<span className="font-medium">Tipo de etiqueta</span>
						<select
							value={layoutKey}
							onChange={(event) =>
								setLayoutKey(event.target.value as LayoutKey)
							}
							className="h-9 rounded-md border border-border/60 bg-background px-2 text-sm"
						>
							{Object.entries(LAYOUTS).map(([key, value]) => (
								<option key={key} value={key}>
									{value.label}
								</option>
							))}
						</select>
					</label>
					{perPage > 1 ? (
						<label className="flex flex-col gap-1 text-sm">
							<span className="font-medium">Pular etiquetas já usadas</span>
							<input
								type="number"
								min={0}
								max={perPage - 1}
								value={skip}
								onChange={(event) =>
									setSkip(Math.max(0, Number(event.target.value) || 0))
								}
								className="h-9 w-24 rounded-md border border-border/60 bg-background px-2 text-sm"
							/>
						</label>
					) : null}
					<p className="max-w-sm text-xs text-muted-foreground">
						Na janela de impressão, use escala 100% (sem "ajustar à página").
						Faça um teste em papel comum antes de usar a folha de etiquetas.
					</p>
				</div>

				{isLoading ? (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<Loader2 className="size-4 animate-spin" /> Carregando produtos...
					</div>
				) : products.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						Nenhum produto encontrado.
					</p>
				) : (
					<div className="overflow-hidden rounded-lg border border-border/60 bg-card">
						<div className="grid grid-cols-[6rem_1fr_6rem_7rem] gap-3 border-b border-border/60 bg-muted/25 px-3 py-2 text-xs font-medium text-muted-foreground">
							<span>Código</span>
							<span>Produto</span>
							<span className="text-right">Estoque</span>
							<span className="text-right">Etiquetas</span>
						</div>
						{products.map((product) => (
							<div
								key={product.id}
								className="grid grid-cols-[6rem_1fr_6rem_7rem] items-center gap-3 border-b border-border/60 px-3 py-1.5 text-sm last:border-b-0"
							>
								<span className="font-mono text-xs">{product.sku}</span>
								<span className="truncate">{product.name}</span>
								<span className="text-right tabular-nums text-muted-foreground">
									{product.quantity}
								</span>
								<input
									type="number"
									min={0}
									aria-label={`Etiquetas de ${product.sku}`}
									value={copies[product.id] ?? Math.max(product.quantity, 0)}
									onChange={(event) =>
										setCopies((prev) => ({
											...prev,
											[product.id]: Math.max(
												0,
												Math.floor(Number(event.target.value) || 0),
											),
										}))
									}
									className="h-8 w-20 justify-self-end rounded-md border border-border/60 bg-background px-2 text-right text-sm tabular-nums"
								/>
							</div>
						))}
					</div>
				)}

				{pages.length > 0 ? (
					<p className="text-xs font-medium text-muted-foreground">
						Prévia da impressão
					</p>
				) : null}
			</div>

			<div className="flex flex-col items-center gap-6 pb-10 print:block print:gap-0 print:p-0">
				{pages.map((page, pageIndex) => (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: pages are positional
						key={pageIndex}
						className="relative bg-white shadow-sm print:break-after-page print:shadow-none"
						style={{
							width: `${layout.page.width}mm`,
							height: `${layout.page.height}mm`,
						}}
					>
						{page.map((data, slotIndex) => {
							const column = slotIndex % layout.columns;
							const row = Math.floor(slotIndex / layout.columns);
							return (
								<div
									// biome-ignore lint/suspicious/noArrayIndexKey: slots are positional
									key={slotIndex}
									className={cn(
										"absolute",
										perPage > 1 &&
											"outline outline-1 outline-dashed outline-black/10 print:outline-none",
									)}
									style={{
										width: `${layout.label_.width}mm`,
										height: `${layout.label_.height}mm`,
										left: `${layout.marginLeft + column * (layout.label_.width + layout.gapX)}mm`,
										top: `${layout.marginTop + row * (layout.label_.height + layout.gapY)}mm`,
									}}
								>
									{data ? (
										<Label
											data={data}
											compact={layoutKey === "thermal-50x30"}
										/>
									) : null}
								</div>
							);
						})}
					</div>
				))}
			</div>
		</div>
	);
}
