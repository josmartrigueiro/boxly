type FinancialsInput = {
	totalValue: string | number;
	taxAmount: string | number;
	platformFeeAmount: string | number;
	items: Array<{ quantity: number; unitCost: string | number | null }>;
};

/**
 * Quanto realmente sobra de uma venda: total cobrado do cliente, menos
 * impostos da nota e taxa da plataforma (líquido), menos o custo dos
 * produtos (lucro). `costKnown` é falso quando algum item não tem custo
 * registrado (vendas antigas), e aí o lucro é parcial.
 */
export function getSaleFinancials(order: FinancialsInput) {
	const total = Number(order.totalValue) || 0;
	const tax = Number(order.taxAmount) || 0;
	const fee = Number(order.platformFeeAmount) || 0;
	const net = total - tax - fee;
	let cost = 0;
	let costKnown = true;
	for (const item of order.items) {
		if (item.unitCost === null || item.unitCost === undefined) {
			costKnown = false;
			continue;
		}
		cost += Number(item.unitCost) * item.quantity;
	}
	const profit = net - cost;
	return {
		total,
		tax,
		fee,
		net,
		cost,
		costKnown,
		profit,
		margin: total > 0 ? (profit / total) * 100 : 0,
	};
}
