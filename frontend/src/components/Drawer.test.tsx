import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Drawer } from "./Drawer";

const state = vi.hoisted(() => ({ selfRaw: 4 as number, calibrated: 5, id:"E", loaded:true, lastYear:4 as number|null, history:null as null | {cycle:string;overall:number;calculated:number;self_weighted:number;reviewer_comment:string;employee_comment:string;goals:never[]} }));

vi.mock("../context", () => ({ useApp: () => ({
  view: "matrix", drawerOpen: true, selectedId: "E", openSections: { goal0: true },
  selected: { historical_pdp:state.history, employee_id: state.id, evidence_loaded:state.loaded, employee_name: "Test Employee", initials: "TE", position_title: "Analyst", position_level: "L3", department: "Finance", reports_to: "Test Manager", depth_label: "3", employment_status: "Permanent", tenure_years: 6.7,
    calculated_rating: 3.28, rating_overall_current: 3, rating_overall_calibrated: state.calibrated, rating_overall_last_year: state.lastYear, self_rating_overall: state.selfRaw, official_rating_overall: 3, review_required: true, source_rating_status: "too_new_to_rate", can_calibrate: false, rationale: "", objectives: [],
    gender: "Female", age: 42, workforce_details: { email: "employee@example.invalid" }, function: "Finance", team: "Reporting", location: "Melbourne", employment_category: "Employee", fte: "1", reportable_fte: "0", review_cycle: "2026", start_date: "2020-02-01", contract_end_date: "2027-06-30", position_id: "POS-1", manager_position_id: "POS-M",
    goals: [{ section: "My Performance Goals", objective_name: "Deliver reporting", weight: 50, metric: "On-time reports", category: "Delivery", rating: null, rating_status: "unrated", self_rating: null, self_rating_status: "too_new_to_rate", comments: "Submitted leader evidence", self_comment: "Submitted employee evidence" },
      // A fraction-unit source weight of 0.125 arrives from the API already converted to 12.5 percentage points.
      { section: "My Performance Goals", objective_name: "Improve controls", weight: 12.5, metric: "Fewer exceptions", category: "Risk", rating: 4, rating_status: "rated", self_rating: 4, self_rating_status: "rated", comments: "Leader notes", self_comment: "Employee notes" }],
  },
}) }));

it("shows persisted profile fields and goal statuses in the employee details", async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
  try {
    await act(async () => root.render(<Drawer />));
    expect(container.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toContain("Summary");
    expect(container.querySelector(".pdp-profile-overview")!.textContent).toContain("Reports toTest Manager");
    expect(container.textContent).not.toContain("Goal-specific comments are available");
    expect(container.textContent).not.toContain("Source evidence changed after import");
    expect(container.querySelector('[aria-label="Review eligibility"]')).toBeNull();
    expect(container.textContent).not.toContain("Included in review");
    expect(container.textContent).not.toContain("Draft from evidence");
    expect(container.querySelector('.pdp-source-details')).toBeNull();
    expect(container.textContent).not.toContain('Unadjusted score');
    expect(container.querySelector('.pdp-overall-comments > div')?.textContent).toBe('Overall performance');
    expect(container.textContent).not.toContain("These source scores are retained separately");
    expect(container.querySelector(".pdp-panel")?.textContent).not.toContain("Workforce as at");
    expect(container.querySelector(".pdp-panel")?.textContent).not.toContain("Calculated score");
    const ratings = container.querySelector('[aria-label="Year-end rating summary"]')!;
    expect(ratings.textContent).toContain("Calibrated5");
    expect(ratings.textContent).toContain("Self rating4");
    expect(ratings.textContent).toContain("Leader rating3.28");
    expect(ratings.textContent).toContain("LY4");
    expect(ratings.textContent).toContain("Original 3 · +2 change");
    expect(ratings.textContent).not.toContain("/ 5");
    expect(ratings.getAttribute("data-calibrated")).toBe("true");
    expect(ratings.textContent).not.toContain("Official");
    expect(container.querySelector('.pdp-edit-rating')?.textContent).toContain("Edit rating");
    expect(container.querySelector(".pdp-panel")!.textContent).toContain("Manager overall comment");
    expect(container.querySelector(".pdp-panel")!.textContent).toContain("Employee overall comment");
    expect(container.querySelector(".pdp-panel")!.textContent!.match(/Not supplied in this extract\./g)).toHaveLength(2);
    await act(async()=>[...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(o=>o.textContent==='Performance')!.click());
    expect(container.textContent).toContain("Performance: Deliver reporting"); expect(container.textContent).toContain("Unrated");
    expect(container.textContent).toContain("Employee self rating: Too new to rate");
    expect(container.textContent).toContain("Submitted leader evidence"); expect(container.textContent).toContain("Submitted employee evidence");
    await act(async()=>[...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(o=>o.textContent==='Summary')!.click());
    const text = container.textContent!;
    expect(text).toContain("Position level"); expect(text).not.toContain("Pay level");
    expect(text).not.toContain("Start date");
    expect(text).not.toContain("Organisation & employment details"); expect(text).not.toContain("Personal details"); expect(text).not.toContain("Pay & cost centre");
    const more = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent!.startsWith("Show more"))!;
    await act(async () => more.click());
    const expanded = container.querySelector('.employee-details-list')!.textContent!;
    expect(expanded).toContain("Start date1 Feb 2020"); expect(expanded).toContain("Position IDPOS-1");
    expect(expanded).toContain("GenderFemale"); expect(expanded).toContain("Age42 years"); expect(expanded).toContain("Emailemployee@example.invalid");
    expect(expanded).not.toContain("Reportable FTE"); expect(expanded).not.toContain("Contract end"); expect(expanded).not.toContain("90000");
    expect(text).not.toContain("Performance: Deliver reporting");
    expect(container.querySelector<HTMLButtonElement>('button[disabled]')).toBeTruthy();
    state.calibrated = 3;
    await act(async () => root.render(<Drawer />));
    const unchanged = container.querySelector('[aria-label="Year-end rating summary"]')!;
    expect(unchanged.textContent).toContain("Overall3");
    expect(unchanged.textContent).not.toContain("Calibrated");
    expect(unchanged.getAttribute("data-calibrated")).toBe("false");
    expect(unchanged.textContent).not.toContain("Original");
    state.calibrated = 5;

  } finally { await act(async () => root.unmount()); container.remove(); }
});

it("keeps expanded employee details across selections and loading until collapsed",async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
 await act(async()=>root.render(<Drawer/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('.employee-details-more')!.click());
 expect(host.querySelector('.employee-details-more')!.getAttribute('aria-expanded')).toBe('true');
 state.id='OTHER';state.loaded=false;
 await act(async()=>root.render(<Drawer/>));
 state.loaded=true;
 await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('.employee-details-more')!.getAttribute('aria-expanded')).toBe('true');
 expect(host.querySelector('.employee-details-list')!.textContent).toContain('OTHER');
 await act(async()=>host.querySelector<HTMLButtonElement>('.employee-details-more')!.click());
 state.id='E';await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('.employee-details-more')!.getAttribute('aria-expanded')).toBe('false');
 }finally{state.id='E';state.loaded=true;await act(async()=>root.unmount());host.remove()}
});

it("updates movement with calibration and hides it without a prior rating",async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
 state.lastYear=4;state.calibrated=5;
 await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('[aria-label="Performance movement"]')!.textContent).toBe('Sustained high performer');
 state.calibrated=3;await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('[aria-label="Performance movement"]')!.textContent).toBe('Natural regression');
 state.calibrated=2;await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('[aria-label="Performance movement"]')!.textContent).toBe('Falling Star');
 state.lastYear=null;await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('[aria-label="Performance movement"]')).toBeNull();
 }finally{state.calibrated=5;state.lastYear=4;await act(async()=>root.unmount());host.remove()}
});

it("switches to read-only historical evidence and back without changing current data",async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 state.history={cycle:'2025',overall:4,calculated:3.5,self_weighted:3,reviewer_comment:'Historical leader evidence',employee_comment:'Historical self evidence',goals:[]};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
 await act(async()=>root.render(<Drawer/>));
 const toggle=()=>host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Show last-year PDP"]')!;
 await act(async()=>toggle().click());
 expect(host.textContent).toContain('Historical leader evidence');expect(host.textContent).toContain('Historical self evidence');
 expect(host.querySelector('.pdp-edit-rating')).toBeNull();
 expect(host.querySelector('[aria-label="Year-end rating summary"]')!.textContent).toContain('Overall4');
 await act(async()=>toggle().click());
 expect(host.querySelector('.pdp-edit-rating')).not.toBeNull();expect(host.textContent).not.toContain('Historical leader evidence');
 state.history=null;await act(async()=>root.render(<Drawer/>));await act(async()=>toggle().click());
 expect(host.textContent).toContain('No last-year PDP extract available');expect(host.textContent).not.toContain('Submitted leader evidence');
 }finally{state.history=null;await act(async()=>root.unmount());host.remove()}
});

it('hides the year switch and returns to this year when the next employee has no prior rating',async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 state.lastYear=4;state.history={cycle:'2025',overall:4,calculated:3.5,self_weighted:3,reviewer_comment:'Historical leader evidence',employee_comment:'Historical self evidence',goals:[]};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
 await act(async()=>root.render(<Drawer/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Show last-year PDP"]')!.click());
 expect(host.textContent).toContain('Historical leader evidence');
 state.id='NO-PRIOR';state.lastYear=null;
 await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('.pdp-year-switch')).toBeNull();
 expect(host.textContent).not.toContain('Historical leader evidence');
 expect(host.querySelector('.pdp-edit-rating')).not.toBeNull();
 state.id='E';state.lastYear=4;
 await act(async()=>root.render(<Drawer/>));
 expect(host.querySelector('[aria-label="Show last-year PDP"]')!.getAttribute('aria-checked')).toBe('false');
 }finally{state.id='E';state.lastYear=4;state.history=null;await act(async()=>root.unmount());host.remove()}
});

it("shows the weighted self rating category (half-up at .5), keeping the raw average for traceability", async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const saved = state.selfRaw;
  for (const [raw, shown] of [[3.49, "3"], [3.5, "4"], [3.79, "4"], [4.5, "5"]] as const) {
    state.selfRaw = raw;
    const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
    try {
      await act(async () => root.render(<Drawer />));
      const self = [...container.querySelectorAll('[aria-label="Year-end rating summary"] .pdp-supporting-rating')].find((el) => el.textContent?.startsWith("Self rating"))!;
      expect(self.querySelector("strong")!.textContent).toBe(shown);
      expect(self.querySelector("strong")!.getAttribute("title")).toContain(`Raw weighted average ${raw}`);
    } finally { act(() => root.unmount()); container.remove(); }
  }
  state.selfRaw = saved;
});

it("shows goal weights as percentages without multiplying the converted value again", async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
  try {
    await act(async () => root.render(<Drawer />));
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((o) => o.textContent === "Performance")!.click());
    expect(container.textContent).toContain("50% weighting");
    expect(container.textContent).toContain("12.5% weighting");
    expect(container.textContent).not.toContain("0.125%");
    expect(container.textContent).not.toContain("1250%");
  } finally { await act(async () => root.unmount()); container.remove(); }
});
