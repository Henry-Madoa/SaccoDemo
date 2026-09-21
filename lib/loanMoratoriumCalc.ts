/*
 * The schedule arithmetic behind a Loan Moratorium / Restructure — pure, no database — ported
 * from AL Tab52204142 "Loan Moratorium" (the OnValidate triggers that derive the dates and the
 * new instalment) and Cod52204008.PostLoanMoratorium / PostLoanRestructure (the schedule rebuild).
 *
 * The four Moratorium Types (Enum52204031):
 *   RESTRUCTURE  a fresh schedule for the outstanding principal over a new number of instalments,
 *                starting from a Restructure Date (subject to the product's repayment cut-off day
 *                and the society's Loan Repayment Start rule, exactly like a new disbursement)
 *   PRINCIPAL    for Moratorium Period months from the Moratorium Start, no principal falls due —
 *                interest still does; the principal is then spread over the remaining months
 *   INTEREST     for the period, no interest falls due — principal still does
 *   FULL         for the period, nothing falls due; the balance is then spread over the remaining
 *                months (no capitalisation of the paused interest — AL does not add it back either)
 *
 * Two deliberate departures from the AL, which computes each instalment of a moratorium with an
 * ad-hoc "principal ÷ remaining months" figure and then keeps looping until the ORIGINAL number of
 * instalments is reached (so an INTEREST moratorium over-collects principal, and the loop comment
 * in the source says as much): here the post-moratorium part is the same amortisation the loan
 * was disbursed with (lib/loans.ts buildSchedule, FLAT or REDUCING), so the rebuilt schedule
 * repays exactly the outstanding principal, and interest during a PRINCIPAL moratorium is the
 * loan's own monthly interest on the balance it is carrying.
 */
import { addMonths, endOfMonth, buildSchedule, repaymentStartDate } from './loans.ts';
import type { Cents, InterestMethod, IsoDate, MoratoriumType, ScheduleDraftRow } from './types.ts';

/** Whole months from `from` to `to` by calendar month, ignoring the day — AL GetMonthsDifference. */
export function monthsBetween(from: IsoDate, to: IsoDate): number {
  const [fy, fm] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  const [ty, tm] = [Number(to.slice(0, 4)), Number(to.slice(5, 7))];
  return (ty - fy) * 12 + (tm - fm);
}

/**
 * AL "Moratorium Period" OnValidate: the moratorium starts at the end of the Moratorium Date's
 * month (CalcDate('CM')) and runs Period months inclusive, so its end is (Period − 1) months on.
 */
export function moratoriumWindow(moratoriumDate: IsoDate, period: number): { start: IsoDate; end: IsoDate } {
  const start = endOfMonth(moratoriumDate, 0);
  return { start, end: endOfMonth(start, Math.max(period, 1) - 1) };
}

/**
 * AL "Restructure Date" OnValidate — the same cut-off-day rule a new disbursement follows
 * (lib/loans.ts repaymentStartDate), so a restructure captured after the product's cut-off day
 * starts repaying a month later.
 */
export function restructureStartDate(restructureDate: IsoDate, cutoffDay: number): IsoDate {
  return repaymentStartDate(restructureDate, cutoffDay);
}

export interface MoratoriumPlanInput {
  type: MoratoriumType;
  principal: Cents;
  annualRate: number;
  method: InterestMethod;
  /** RESTRUCTURE: the new first due date and instalment count. */
  repaymentStart?: IsoDate | null;
  installments?: number;
  /** PRINCIPAL / INTEREST / FULL: the moratorium window and the months left after it. */
  moratoriumStart?: IsoDate | null;
  moratoriumPeriod?: number;
  remainingInstallments?: number;
}

export interface MoratoriumPlan {
  rows: ScheduleDraftRow[];
  /** AL "New Monthly Installment": the first instalment that carries both principal and interest. */
  newInstallment: Cents;
  totalInterest: Cents;
  lastDueDate: IsoDate | null;
}

/**
 * The rows that replace the loan's remaining schedule. installment_no starts at 1 here; the
 * caller renumbers after whatever rows it keeps.
 */
export function planMoratoriumSchedule(input: MoratoriumPlanInput): MoratoriumPlan {
  const { type, principal, annualRate, method } = input;
  if (principal <= 0) throw new Error('There is no principal outstanding to reschedule');
  const r = annualRate / 100 / 12;
  const monthlyInterestOn = (balance: Cents): Cents => Math.round(balance * r);

  let rows: ScheduleDraftRow[] = [];

  if (type === 'RESTRUCTURE') {
    const n = input.installments ?? 0;
    if (!input.repaymentStart) throw new Error('A repayment start date is required');
    if (n <= 0) throw new Error('The number of instalments must be at least one');
    rows = buildSchedule(principal, annualRate, n, method, input.repaymentStart).rows;
  } else {
    const period = input.moratoriumPeriod ?? 0;
    const remaining = input.remainingInstallments ?? 0;
    const start = input.moratoriumStart;
    if (!start) throw new Error('A moratorium start date is required');
    if (period <= 0) throw new Error('The moratorium period must be at least one month');
    if (remaining <= 0) throw new Error('The moratorium leaves no instalments to repay the loan over');
    const afterStart = addMonths(start, period);

    if (type === 'INTEREST') {
      // Principal keeps falling due through the pause; only the interest is waived.
      rows = buildSchedule(principal, annualRate, period + remaining, method, start).rows
        .map((row, i) => (i < period ? { ...row, interest_due: 0 } : row));
    } else {
      // PRINCIPAL: interest on the carried balance each paused month. FULL: nothing at all.
      for (let i = 0; i < period; i++) {
        rows.push({
          installment_no: i + 1,
          due_date: addMonths(start, i),
          opening_balance: principal,
          principal_due: 0,
          interest_due: type === 'PRINCIPAL' ? monthlyInterestOn(principal) : 0,
        });
      }
      const tail = buildSchedule(principal, annualRate, remaining, method, afterStart).rows;
      rows.push(...tail.map((row, i) => ({ ...row, installment_no: period + i + 1 })));
    }
  }

  rows = rows.map((row, i) => ({ ...row, installment_no: i + 1 }));
  const firstFull = rows.find((row) => row.principal_due > 0 && (row.interest_due > 0 || r === 0)) ?? rows[rows.length - 1];
  return {
    rows,
    newInstallment: firstFull ? firstFull.principal_due + firstFull.interest_due : 0,
    totalInterest: rows.reduce((sum, row) => sum + row.interest_due, 0),
    lastDueDate: rows.length ? rows[rows.length - 1].due_date : null,
  };
}
