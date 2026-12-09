import { Checkbox } from "@/components/ui/checkbox";
import { FieldRow, FieldRowDivider } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { CurrencyField } from "@/components/ui/number-field";
import type { getSaleFinancials } from "@/lib/sales-financials";
import { cn } from "@/lib/utils";

export type SaleFinancialsValue = {
	invoiceIssued: boolean;
	invoiceNumber: string;
	taxAmount: number;
	platformFeeAmount: number;
};

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
	style: "currency",
	currency: "BRL",
});

const percentFormatter = new Intl.NumberFormat("pt-BR", {
	maximumFractionDigits: 1,
});

type SaleFinancialsFieldsProps = {
	value: SaleFinancialsValue;
	onChange: (next: Partial<SaleFinancialsValue>) => void;
	/** Shows the platform fee row (TikTok sales, or any sale that has a fee). */
	showPlatformFee: boolean;
	taxDescription: string;
	feeDescription: string;
	idPrefix?: string;
};

/**
 * Nota fiscal + impostos + taxa da plataforma. Usado no cadastro da venda e
 * na edição depois (na página da venda).
 */
export function SaleFinancialsFields({
	value,
	onChange,
	showPlatformFee,
	taxDescription,
	feeDescription,
	idPrefix = "sale",
}: SaleFinancialsFieldsProps) {
	const invoiceCheckboxId = `${idPrefix}-invoice-issued`;

	return (
		<>
			<FieldRow
				label="Nota fiscal"
				htmlFor={invoiceCheckboxId}
				description={taxDescription}
				contentClassName="max-w-md"
			>
				<label
					htmlFor={invoiceCheckboxId}
					className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm font-medium text-foreground"
				>
					<Checkbox
						id={invoiceCheckboxId}
						checked={value.invoiceIssued}
						onCheckedChange={(checked) =>
							onChange({ invoiceIssued: checked === true })
						}
					/>
					Emiti nota fiscal nesta venda
				</label>
				{value.invoiceIssued ? (
					<div className="mt-2 grid grid-cols-2 gap-3">
						<div className="flex flex-col gap-1">
							<span className="text-xs text-muted-foreground">
								Nº da nota (opcional)
							</span>
							<Input
								aria-label="Número da nota fiscal"
								placeholder="Ex: 000123"
								value={value.invoiceNumber}
								onChange={(event) =>
									onChange({ invoiceNumber: event.target.value })
								}
								className="font-mono"
							/>
						</div>
						<div className="flex flex-col gap-1">
							<span className="text-xs text-muted-foreground">
								Impostos da nota
							</span>
							<CurrencyField
								aria-label="Impostos da nota fiscal"
								minValue={0}
								value={value.taxAmount}
								onChange={(taxAmount) =>
									onChange({ taxAmount: taxAmount || 0 })
								}
							/>
						</div>
					</div>
				) : null}
			</FieldRow>

			{showPlatformFee ? (
				<>
					<FieldRowDivider />
					<FieldRow
						label="Taxa do TikTok"
						description={feeDescription}
						contentClassName="max-w-xs"
					>
						<CurrencyField
							aria-label="Taxa do TikTok"
							minValue={0}
							value={value.platformFeeAmount}
							onChange={(platformFeeAmount) =>
								onChange({ platformFeeAmount: platformFeeAmount || 0 })
							}
						/>
					</FieldRow>
				</>
			) : null}
		</>
	);
}

/** Total → líquido → lucro, linha a linha. */
export function SaleFinancialsSummary({
	financials,
	className,
}: {
	financials: ReturnType<typeof getSaleFinancials>;
	className?: string;
}) {
	const { total, tax, fee, net, cost, costKnown, profit, margin } = financials;

	return (
		<div
			className={cn(
				"w-full max-w-xs space-y-1.5 font-mono text-sm tabular-nums",
				className,
			)}
		>
			<Row label="Total da venda" value={currencyFormatter.format(total)} />
			{tax > 0 ? (
				<Row
					label="Impostos (NF)"
					value={`−${currencyFormatter.format(tax)}`}
					muted
				/>
			) : null}
			{fee > 0 ? (
				<Row
					label="Taxa do TikTok"
					value={`−${currencyFormatter.format(fee)}`}
					muted
				/>
			) : null}
			<Row
				label="Líquido recebido"
				value={currencyFormatter.format(net)}
				strong
				divider
			/>
			<Row
				label={costKnown ? "Custo dos produtos" : "Custo (parcial)"}
				value={`−${currencyFormatter.format(cost)}`}
				muted
			/>
			<div
				className={cn(
					"flex items-center justify-between border-t border-border/60 pt-2",
					profit >= 0 ? "text-emerald-600" : "text-destructive",
				)}
			>
				<span className="font-sans text-sm font-medium">
					Lucro
					{total > 0 ? (
						<span className="ml-1 text-xs font-normal">
							({percentFormatter.format(margin)}%)
						</span>
					) : null}
				</span>
				<span className="text-lg font-semibold">
					{currencyFormatter.format(profit)}
				</span>
			</div>
			{!costKnown ? (
				<p className="font-sans text-xs text-muted-foreground">
					Algum item foi vendido antes de o Boxly guardar o custo na venda,
					então o lucro pode estar maior que o real.
				</p>
			) : null}
		</div>
	);
}

function Row({
	label,
	value,
	muted,
	strong,
	divider,
}: {
	label: string;
	value: string;
	muted?: boolean;
	strong?: boolean;
	divider?: boolean;
}) {
	return (
		<div
			className={cn(
				"flex items-center justify-between",
				muted ? "text-muted-foreground" : "text-foreground",
				strong && "font-semibold",
				divider && "border-t border-border/60 pt-1.5",
			)}
		>
			<span className="font-sans text-sm">{label}</span>
			<span>{value}</span>
		</div>
	);
}
