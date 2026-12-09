import { useEffect, useState } from "react";

const STORAGE_KEY = "boxly:invoice-tax-rate";
export const DEFAULT_INVOICE_TAX_RATE = 0;

function readStoredRate(): number {
	if (typeof window === "undefined") return DEFAULT_INVOICE_TAX_RATE;
	const stored = window.localStorage.getItem(STORAGE_KEY);
	const parsed = stored ? Number(stored) : Number.NaN;
	return Number.isFinite(parsed) && parsed >= 0
		? parsed
		: DEFAULT_INVOICE_TAX_RATE;
}

// Guarda a alíquota de imposto da nota fiscal no navegador (mesmo esquema da
// comissão do TikTok) até termos uma tabela de configurações no banco.
export function useInvoiceTaxRate() {
	const [taxRate, setTaxRateState] = useState(DEFAULT_INVOICE_TAX_RATE);

	useEffect(() => {
		setTaxRateState(readStoredRate());
	}, []);

	function updateRate(value: number) {
		setTaxRateState(value);
		window.localStorage.setItem(STORAGE_KEY, String(value));
	}

	return { taxRate, setTaxRate: updateRate };
}
