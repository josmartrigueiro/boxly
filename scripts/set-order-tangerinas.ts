// Preenche as Tangerinas dos produtos de um ou mais pedidos de compra:
// preço de venda ÷ R$ 9, arredondado para cima, no máximo 5.
// Considera os produtos criados pelo pedido e os que ele repôs.
//
// Uso:
//   bun scripts/set-order-tangerinas.ts <purchaseOrderId> [outroId...]          (simulação, não grava nada)
//   bun scripts/set-order-tangerinas.ts <purchaseOrderId> [outroId...] --apply  (grava)
import { config } from "dotenv";
import { eq, inArray, or } from "drizzle-orm";

config({ path: [".env.local", ".env"] });

const { db } = await import("#/db");
const { products, purchaseOrders, stockMovements } = await import(
	"#/db/schema"
);

const REAIS_PER_TANGERINA = 9;
const MAX_TANGERINAS = 5;

function tangerinasFor(salePrice: number): number {
	if (salePrice <= 0) return 0;
	return Math.min(MAX_TANGERINAS, Math.ceil(salePrice / REAIS_PER_TANGERINA));
}

const money = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;

async function main() {
	const args = process.argv.slice(2);
	const apply = args.includes("--apply");
	const orderIds = args.filter((arg) => arg !== "--apply");
	if (orderIds.length === 0) {
		console.error(
			"Informe o id do pedido: bun scripts/set-order-tangerinas.ts <purchaseOrderId> [--apply]",
		);
		process.exit(1);
	}

	const orders = await db.query.purchaseOrders.findMany({
		where: inArray(purchaseOrders.id, orderIds),
		with: { supplier: true },
	});
	if (orders.length !== orderIds.length) {
		throw new Error("Algum pedido informado não foi encontrado.");
	}

	const rows = await db
		.select({
			id: products.id,
			sku: products.sku,
			name: products.name,
			salePrice: products.salePrice,
			tangerinas: products.tangerinas,
		})
		.from(products)
		.where(
			or(
				inArray(products.purchaseOrderId, orderIds),
				inArray(
					products.id,
					db
						.select({ id: stockMovements.productId })
						.from(stockMovements)
						.where(inArray(stockMovements.purchaseOrderId, orderIds)),
				),
			),
		)
		.orderBy(products.name);

	for (const order of orders) {
		console.log(
			`Pedido ${order.supplier.name} · ${order.orderDate.toISOString().slice(0, 10)}`,
		);
	}
	console.log(`\n${rows.length} produtos:\n`);

	const changes = rows
		.map((row) => ({
			...row,
			price: Number(row.salePrice),
			to: tangerinasFor(Number(row.salePrice)),
		}))
		.filter((row) => {
			const changed = row.to !== row.tangerinas;
			console.log(
				`  ${changed ? "→" : "="} ${row.sku} ${row.name} · ${money(row.price)} · ${row.tangerinas} → ${row.to}`,
			);
			return changed;
		});

	if (!apply) {
		console.log(
			`\n${changes.length} produto(s) mudariam. Simulação apenas, nada foi gravado. Rode de novo com --apply para gravar.`,
		);
		return;
	}
	if (changes.length === 0) {
		console.log("\nNada para gravar.");
		return;
	}

	const statements = changes.map((row) =>
		db
			.update(products)
			.set({ tangerinas: row.to })
			.where(eq(products.id, row.id)),
	);
	// neon-http executa o batch numa única transação: ou grava tudo, ou nada.
	await db.batch(statements as [never, ...never[]]);
	console.log(`\nGravado: Tangerinas de ${changes.length} produto(s).`);
}

await main();
