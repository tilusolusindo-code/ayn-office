const rupiah=new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})
/** The API returns canonical decimal strings; never go through JS Number. */
export const formatAnnualCashIdr=(amount:string)=>rupiah.format(BigInt(amount))
