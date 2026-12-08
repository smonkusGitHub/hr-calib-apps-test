import { useId, type ReactNode } from "react";
import { sourceDateLabel } from "../extractFields";
import type { Employee } from "../types";

export function EmployeeDetails({ employee, facts, more, setMore }: {
  employee: Employee;
  more: boolean;
  setMore: (more: boolean) => void;
  facts: { k: string; v: ReactNode; c?: string }[];
}) {
  const listId = useId();
  const extra = [
    { k: "Gender", v: employee.gender },
    { k: "Age", v: employee.age == null ? null : `${employee.age} years` },
    { k: "Function", v: employee.function },
    { k: "Location", v: employee.location },
    { k: "Team", v: employee.team },
    { k: "Category", v: employee.employment_category },
    { k: "FTE", v: employee.fte },
    { k: "Start date", v: employee.start_date ? sourceDateLabel(employee.start_date) : null },
    { k: "Position ID", v: employee.position_id },
    { k: "Employee ID", v: employee.employee_id },
    { k: "Email", v: employee.workforce_details?.email },
  ];
  return <div className="employee-details">
    <dl className="employee-details-list" id={listId}>
      {[...facts, ...(more ? extra : [])].map((fact) => <div key={fact.k}>
        <dt>{fact.k}</dt><dd style={{ color: "c" in fact ? fact.c : undefined }}>{fact.v == null || fact.v === "" ? "Not supplied" : fact.v}</dd>
      </div>)}
    </dl>
    <button className="ghost employee-details-more" aria-expanded={more} aria-controls={listId}
      onClick={() => setMore(!more)}>{more ? "Show less" : "Show more"}<span aria-hidden="true">{more ? "⌃" : "⌄"}</span></button>
  </div>;
}
