import { relations } from "drizzle-orm";
import {
	boolean,
	integer,
	numeric,
	pgEnum,
	pgTable,
	serial,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";

export const todos = pgTable("todos", {
	id: serial().primaryKey(),
	title: text().notNull(),
	createdAt: timestamp("created_at").defaultNow(),
});

export const user = pgTable("user", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: boolean("email_verified").default(false).notNull(),
	image: text("image"),
	role: text("role"),
	banned: boolean("banned").default(false),
	banReason: text("ban_reason"),
	banExpires: timestamp("ban_expires"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
});

export const session = pgTable("session", {
	id: text("id").primaryKey(),
	expiresAt: timestamp("expires_at").notNull(),
	token: text("token").notNull().unique(),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.$onUpdate(() => new Date())
		.notNull(),
	ipAddress: text("ip_address"),
	userAgent: text("user_agent"),
	impersonatedBy: text("impersonated_by"),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
	id: text("id").primaryKey(),
	accountId: text("account_id").notNull(),
	providerId: text("provider_id").notNull(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	accessToken: text("access_token"),
	refreshToken: text("refresh_token"),
	idToken: text("id_token"),
	accessTokenExpiresAt: timestamp("access_token_expires_at"),
	refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
	scope: text("scope"),
	password: text("password"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.$onUpdate(() => new Date())
		.notNull(),
});

export const verification = pgTable("verification", {
	id: text("id").primaryKey(),
	identifier: text("identifier").notNull(),
	value: text("value").notNull(),
	expiresAt: timestamp("expires_at").notNull(),
	createdAt: timestamp("created_at").defaultNow(),
	updatedAt: timestamp("updated_at").defaultNow(),
});

export const userRelations = relations(user, ({ many }) => ({
	sessions: many(session),
	accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
	user: one(user, { fields: [session.userId], references: [user.id] }),
}));

export const accountRelations = relations(account, ({ one }) => ({
	user: one(user, { fields: [account.userId], references: [user.id] }),
}));

export const purchaseOrderStatusEnum = pgEnum("purchase_order_status", [
	"pending",
	"in_transit",
	"received",
	"cancelled",
]);

export const suppliers = pgTable("suppliers", {
	id: uuid("id").primaryKey().defaultRandom(),
	name: text("name").notNull(),
	cnpj: text("cnpj").unique(),
	platform: text("platform"),
	location: text("location"),
	phone: text("phone"),
	notes: text("notes"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
});

export const purchaseOrders = pgTable("purchase_orders", {
	id: uuid("id").primaryKey().defaultRandom(),
	supplierId: uuid("supplier_id")
		.notNull()
		.references(() => suppliers.id, { onDelete: "restrict" }),
	orderDate: timestamp("order_date").notNull(),
	itemsCount: integer("items_count").notNull().default(0),
	productsValue: numeric("products_value", {
		precision: 10,
		scale: 2,
	}).notNull(),
	status: purchaseOrderStatusEnum("status").notNull().default("pending"),
	notes: text("notes"),
	sourceXml: text("source_xml"),
	nfeKey: text("nfe_key").unique(),
	createdById: text("created_by_id").references(() => user.id, {
		onDelete: "set null",
	}),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
});

export const purchaseOrderChargeKindEnum = pgEnum(
	"purchase_order_charge_kind",
	["percentage", "fixed"],
);

export const purchaseOrderCharges = pgTable("purchase_order_charges", {
	id: uuid("id").primaryKey().defaultRandom(),
	purchaseOrderId: uuid("purchase_order_id")
		.notNull()
		.references(() => purchaseOrders.id, { onDelete: "cascade" }),
	name: text("name").notNull(),
	kind: purchaseOrderChargeKindEnum("kind").notNull().default("fixed"),
	value: numeric("value", { precision: 10, scale: 2 }).notNull(),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const supplierRelations = relations(suppliers, ({ many }) => ({
	purchaseOrders: many(purchaseOrders),
}));

export const purchaseOrderRelations = relations(
	purchaseOrders,
	({ one, many }) => ({
		supplier: one(suppliers, {
			fields: [purchaseOrders.supplierId],
			references: [suppliers.id],
		}),
		createdBy: one(user, {
			fields: [purchaseOrders.createdById],
			references: [user.id],
		}),
		charges: many(purchaseOrderCharges),
		products: many(products),
		stockMovements: many(stockMovements),
	}),
);

export const purchaseOrderChargeRelations = relations(
	purchaseOrderCharges,
	({ one }) => ({
		purchaseOrder: one(purchaseOrders, {
			fields: [purchaseOrderCharges.purchaseOrderId],
			references: [purchaseOrders.id],
		}),
	}),
);

export const productStatusEnum = pgEnum("product_status", [
	"active",
	"inactive",
]);

export const products = pgTable("products", {
	id: uuid("id").primaryKey().defaultRandom(),
	sku: text("sku").notNull().unique(),
	/** Código de barras de fábrica (EAN/UPC) impresso na embalagem, se houver. */
	barcode: text("barcode").unique(),
	name: text("name").notNull(),
	brand: text("brand"),
	category: text("category").notNull(),
	unitCost: numeric("unit_cost", { precision: 12, scale: 6 }).notNull(),
	salePrice: numeric("sale_price", { precision: 10, scale: 2 }).notNull(),
	tangerinas: integer("tangerinas").notNull().default(0),
	quantity: integer("quantity").notNull().default(0),
	receivedQuantity: integer("received_quantity"),
	purchaseOrderId: uuid("purchase_order_id").references(
		() => purchaseOrders.id,
		{ onDelete: "set null" },
	),
	photoUrl: text("photo_url"),
	photoThumbnailUrl: text("photo_thumbnail_url"),
	saleLink: text("sale_link"),
	status: productStatusEnum("status").notNull().default("active"),
	notes: text("notes"),
	createdById: text("created_by_id").references(() => user.id, {
		onDelete: "set null",
	}),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
});

export const stockMovementTypeEnum = pgEnum("stock_movement_type", [
	"entrada",
	"saida",
	"ajuste",
]);

export const salesChannelEnum = pgEnum("sales_channel", [
	"tiktok",
	"whatsapp",
	"instagram",
]);

export const salesOrderStatusEnum = pgEnum("sales_order_status", [
	"completed",
	"cancelled",
]);

export const salesDiscountTypeEnum = pgEnum("sales_discount_type", [
	"percentage",
	"fixed",
]);

export const salesOrders = pgTable("sales_orders", {
	id: uuid("id").primaryKey().defaultRandom(),
	channel: salesChannelEnum("channel").notNull(),
	customerName: text("customer_name"),
	orderDate: timestamp("order_date").notNull(),
	subtotalValue: numeric("subtotal_value", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	discountType: salesDiscountTypeEnum("discount_type"),
	discountValue: numeric("discount_value", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	discountAmount: numeric("discount_amount", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	totalValue: numeric("total_value", { precision: 10, scale: 2 }).notNull(),
	/** Se foi emitida nota fiscal para esta venda. */
	invoiceIssued: boolean("invoice_issued").notNull().default(false),
	invoiceNumber: text("invoice_number"),
	/** Impostos da nota fiscal, em reais. */
	taxAmount: numeric("tax_amount", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	/** Comissão/taxas descontadas pela plataforma (ex.: TikTok Shop), em reais. */
	platformFeeAmount: numeric("platform_fee_amount", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	status: salesOrderStatusEnum("status").notNull().default("completed"),
	notes: text("notes"),
	createdById: text("created_by_id").references(() => user.id, {
		onDelete: "set null",
	}),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
});

export const salesOrderItems = pgTable("sales_order_items", {
	id: uuid("id").primaryKey().defaultRandom(),
	salesOrderId: uuid("sales_order_id")
		.notNull()
		.references(() => salesOrders.id, { onDelete: "cascade" }),
	productId: uuid("product_id").references(() => products.id, {
		onDelete: "set null",
	}),
	productName: text("product_name").notNull(),
	quantity: integer("quantity").notNull(),
	unitPrice: numeric("unit_price", { precision: 10, scale: 2 }).notNull(),
	/** Custo unitário do produto no momento da venda, para calcular o lucro. */
	unitCost: numeric("unit_cost", { precision: 12, scale: 6 }),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const stockMovements = pgTable("stock_movements", {
	id: uuid("id").primaryKey().defaultRandom(),
	productId: uuid("product_id")
		.notNull()
		.references(() => products.id, { onDelete: "cascade" }),
	type: stockMovementTypeEnum("type").notNull(),
	quantity: integer("quantity").notNull(),
	unitCost: numeric("unit_cost", { precision: 12, scale: 6 }),
	purchaseOrderId: uuid("purchase_order_id").references(
		() => purchaseOrders.id,
		{ onDelete: "set null" },
	),
	salesOrderId: uuid("sales_order_id").references(() => salesOrders.id, {
		onDelete: "set null",
	}),
	date: timestamp("date").notNull(),
	reason: text("reason"),
	createdById: text("created_by_id").references(() => user.id, {
		onDelete: "set null",
	}),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const salesOrderRelations = relations(salesOrders, ({ one, many }) => ({
	createdBy: one(user, {
		fields: [salesOrders.createdById],
		references: [user.id],
	}),
	items: many(salesOrderItems),
	movements: many(stockMovements),
}));

export const salesOrderItemRelations = relations(
	salesOrderItems,
	({ one }) => ({
		salesOrder: one(salesOrders, {
			fields: [salesOrderItems.salesOrderId],
			references: [salesOrders.id],
		}),
		product: one(products, {
			fields: [salesOrderItems.productId],
			references: [products.id],
		}),
	}),
);

export const productRelations = relations(products, ({ one, many }) => ({
	purchaseOrder: one(purchaseOrders, {
		fields: [products.purchaseOrderId],
		references: [purchaseOrders.id],
	}),
	createdBy: one(user, {
		fields: [products.createdById],
		references: [user.id],
	}),
	movements: many(stockMovements),
}));

export const stockMovementRelations = relations(stockMovements, ({ one }) => ({
	product: one(products, {
		fields: [stockMovements.productId],
		references: [products.id],
	}),
	purchaseOrder: one(purchaseOrders, {
		fields: [stockMovements.purchaseOrderId],
		references: [purchaseOrders.id],
	}),
	salesOrder: one(salesOrders, {
		fields: [stockMovements.salesOrderId],
		references: [salesOrders.id],
	}),
	createdBy: one(user, {
		fields: [stockMovements.createdById],
		references: [user.id],
	}),
}));
