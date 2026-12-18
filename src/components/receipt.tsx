import { dateOnly, dateTime, taka } from "@/lib/format";
import { returnDeadline } from "@/lib/return-policy";
import { METHOD_LABEL, returnedQty, type Sale } from "@/lib/types";

/**
 * The printed receipt, the one rich object on the POS: paper, mono figures, a torn edge. Shows what the customer
 * needs later: receipt number (for returns) and the last day they can bring things back.
 */
export function Receipt({ sale }: { sale: Sale }) {
  const credit = Number(sale.creditApplied);
  const paid = Number(sale.total) - credit;
  return (
    <div className="print-receipt mx-auto w-full max-w-[340px] drop-shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
      <div className="bg-[#fffdf8] px-6 pt-6 pb-5 font-mono text-[13px] leading-5 text-ink">
        <div className="text-center">
          <p className="font-sans text-sm font-semibold">Retail Ops</p>
          <p className="text-ink-2">{sale.location.name}</p>
          <p className="mt-2 text-ink-3">
            Receipt {sale.receiptNo} · {dateTime(sale.createdAt)}
          </p>
        </div>

        <div className="my-4 border-t border-dashed border-ink/25" />

        <ul className="space-y-3">
          {sale.items.map((i) => {
            const back = returnedQty(i);
            return (
              <li key={i.id}>
                <p className="font-sans">{i.variant.product.name}</p>
                <div className="flex justify-between text-ink-2 tnum">
                  <span>
                    {i.variant.color} {i.variant.size} · {i.quantity} × {Number(i.unitPrice).toLocaleString("en-IN")}
                  </span>
                  <span className="text-ink">{(i.quantity * Number(i.unitPrice)).toLocaleString("en-IN")}</span>
                </div>
                {back > 0 && <p className="text-accent">{back} returned</p>}
              </li>
            );
          })}
        </ul>

        <div className="my-4 border-t border-dashed border-ink/25" />

        <dl className="space-y-1 tnum">
          <div className="flex justify-between text-base font-medium">
            <dt className="font-sans">Total</dt>
            <dd>{taka(sale.total)}</dd>
          </div>
          {credit > 0 && (
            <div className="flex justify-between text-ink-2">
              <dt>Exchange credit</dt>
              <dd>− {taka(credit)}</dd>
            </div>
          )}
          <div className="flex justify-between text-ink-2">
            <dt>{credit > 0 && paid === 0 ? "Paid" : `Paid · ${METHOD_LABEL[sale.paymentMethod]}`}</dt>
            <dd>{taka(paid)}</dd>
          </div>
        </dl>

        <div className="my-4 border-t border-dashed border-ink/25" />

        <p className="text-center text-xs text-ink-2">
          Exchange or return at this outlet
          <br />
          until {dateOnly(returnDeadline(new Date(sale.createdAt)))}
        </p>
        <p className="mt-2 text-center text-xs text-ink-3">Served by {sale.user.name}</p>
      </div>
      {/* torn paper edge */}
      <div className="h-2 bg-[linear-gradient(135deg,#fffdf8_50%,transparent_50%),linear-gradient(225deg,#fffdf8_50%,transparent_50%)] bg-[length:12px_8px] bg-repeat-x" />
    </div>
  );
}
