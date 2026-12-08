"""Deterministic dummy population, matching dummyData.js plus last-year ratings."""

from __future__ import annotations

from .models import Employee, Objective

FIRST_NAMES = [
    "James", "Olivia", "William", "Sophia", "Benjamin", "Isabella", "Lucas", "Mia",
    "Henry", "Charlotte", "Alexander", "Amelia", "Michael", "Harper", "Ethan", "Evelyn",
    "Daniel", "Abigail", "Matthew", "Emily", "Aiden", "Elizabeth", "Joseph", "Mila",
    "Samuel", "Ella", "David", "Avery", "John", "Sofia", "Carter", "Camila", "Luke",
    "Aria", "Anthony", "Scarlett", "Isaac", "Victoria", "Dylan", "Madison",
]
LAST_NAMES = [
    "Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller", "Davis",
    "Rodriguez", "Martinez", "Hernandez", "Lopez", "Gonzalez", "Wilson", "Anderson",
    "Thomas", "Taylor", "Moore", "Jackson", "Martin", "Lee", "Perez", "Thompson",
    "White", "Harris", "Sanchez", "Clark", "Ramirez", "Lewis", "Robinson", "Walker",
    "Young", "Allen", "King", "Wright", "Scott", "Torres", "Nguyen", "Hill", "Flores",
]
GENDERS = ["Male", "Female", "Non-binary"]
LEVELS = ["Level 2", "Level 3", "Level 4", "Level 5"]
DEPARTMENTS = [
    {"name": "Finance", "manager": "Sarah Jenkins", "skew": "high", "count": 30},
    {"name": "IT", "manager": "David Chen", "skew": "low", "count": 30},
    {"name": "Member Services", "manager": "Elena Rossi", "skew": "normal", "count": 40},
]
DEPTH_MAP = {"Level 5": 1, "Level 4": 2, "Level 3": 3, "Level 2": 4}


class SeededRandom:
    """Numeric LCG matching the prototype's seeded Math.random."""

    def __init__(self, seed: int = 20260918) -> None:
        self.s = seed

    def random(self) -> float:
        self.s = (self.s * 1664525 + 1013904223) % 4294967296
        return self.s / 4294967296


def fnv1a(text: str) -> float:
    h = 2166136261
    for ch in text:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h / 4294967296


def last_year_rating(employee_id: str, current: int | None) -> int:
    h = fnv1a(employee_id)
    if current is None:
        return 2 + int(h * 3)
    delta = -1 if h < 0.24 else (0 if h < 0.68 else 1)
    return min(5, max(1, current - delta))


def tenure_band(years: float | None) -> str:
    if years is None:
        return "Not supplied"
    if years < 2:
        return "Under 2 years"
    if years < 5:
        return "2 to 5 years"
    if years < 8:
        return "5 to 8 years"
    return "8 years or more"


def depth_from_level(level: str) -> tuple[int, str]:
    depth = DEPTH_MAP.get(level, 4)
    return depth, "4+" if depth >= 4 else str(depth)


def initials(name: str) -> str:
    # split() with no argument splits on any whitespace run (including NBSP) and drops empties.
    return "".join(p[0] for p in (name or "").split())[:2]


def short_name(name: str) -> str:
    parts = (name or "").split()
    if len(parts) < 2:
        return parts[0] if parts else ""
    return f"{parts[0]} {parts[1][0]}."


def self_note(rating: int | None, topic: str) -> str | None:
    if rating is None:
        return None
    return {
        1: f"I recognise {topic} fell short this year. I have agreed a support plan with my leader.",
        2: f"My {topic} was inconsistent. I have identified where I need to lift and the support I need to get there.",
        3: f"I believe {topic} met the agreed expectations and I delivered what was committed.",
        4: f"I went beyond the agreed expectations on {topic} and picked up additional scope during the year.",
        5: f"I set the standard for {topic} this year and supported others to lift alongside me.",
    }.get(rating)


def generate_records() -> list[dict]:
    rng = SeededRandom()
    data: list[dict] = []
    emp_id = 1000
    for dept in DEPARTMENTS:
        for _ in range(dept["count"]):
            fname = FIRST_NAMES[int(rng.random() * len(FIRST_NAMES))]
            lname = LAST_NAMES[int(rng.random() * len(LAST_NAMES))]
            gender = GENDERS[int(rng.random() * len(GENDERS))]
            missing = rng.random() < 0.15
            overall = values = team = None
            if not missing:
                if dept["skew"] == "high":
                    overall = (int(rng.random() * 2) + 4) if rng.random() < 0.7 else 3
                elif dept["skew"] == "low":
                    overall = (int(rng.random() * 2) + 1) if rng.random() < 0.7 else 3
                else:
                    rand = rng.random()
                    if rand < 0.1:
                        overall = 1
                    elif rand < 0.3:
                        overall = 2
                    elif rand < 0.7:
                        overall = 3
                    elif rand < 0.9:
                        overall = 4
                    else:
                        overall = 5
                values = min(5, max(1, overall + (int(rng.random() * 3) - 1)))
                team = min(5, max(1, overall + (int(rng.random() * 3) - 1)))

            obj2 = None if missing else min(5, max(1, overall + int(rng.random() * 2)))
            employee_id = f"EMP-{emp_id}"
            emp_id += 1
            data.append(
                {
                    "employee_id": employee_id,
                    "employee_name": f"{fname} {lname}",
                    "position_title": f"{dept['name']} Specialist",
                    "position_level": LEVELS[int(rng.random() * len(LEVELS))],
                    "department": dept["name"],
                    "reports_to": dept["manager"],
                    "dotted_line_to": "Cameron McIntosh" if rng.random() > 0.8 else None,
                    "employment_status": "Part-time" if rng.random() > 0.9 else "Full-time",
                    "tenure_years": round(rng.random() * 10, 1),
                    "age": int(rng.random() * 40) + 22,
                    "gender": gender,
                    "rating_overall_current": overall,
                    "rating_overall_calibrated": overall,
                    "rating_overall_last_year": last_year_rating(employee_id, overall),
                    "overall_summary_comments": None
                    if missing
                    else (
                        f"Overall performance for the year aligns with a rating of {overall}. "
                        "Deliverables were met according to expectations for this level, and variable outcomes will reflect this contribution."
                    ),
                    "rating_values": values,
                    "comments_values": None
                    if missing
                    else f"Demonstrated CPA Australia Way values at a level {values} capacity during interactions.",
                    "rating_team_leadership": team,
                    "comments_team_leadership": None
                    if missing
                    else f"Team contribution and leadership behaviours evaluated at a {team}.",
                    "rationale": "",
                    "objectives": [
                        {
                            "objective_name": "Deliver core project milestones",
                            "rating": overall,
                            "comments": None
                            if missing
                            else f"Project milestones delivered consistent with a {overall} rating.",
                        },
                        {
                            "objective_name": "Process improvement initiative",
                            "rating": obj2,
                            "comments": None if missing else "Process improvements were implemented as scheduled.",
                        },
                        {
                            "objective_name": "Stakeholder engagement",
                            "rating": overall,
                            "comments": None if missing else "Feedback from stakeholders was factored into this assessment.",
                        },
                        {
                            "objective_name": "Compliance and Risk",
                            "rating": None if missing else 3,
                            "comments": None if missing else "All mandatory compliance and risk obligations completed on time.",
                        },
                    ],
                }
            )
    return data


def employee_to_payload(emp: Employee, *, show_demographics: bool = True) -> dict:
    depth, depth_label = depth_from_level(emp.position_level)
    objectives = []
    for obj in emp.objectives:
        objectives.append(
            {
                "objective_name": obj.objective_name,
                "rating": obj.rating,
                "comments": obj.comments,
                "self_comment": self_note(obj.rating, obj.objective_name.lower()),
            }
        )
    return {
        "employee_id": emp.employee_id,
        "employee_name": emp.employee_name,
        "position_title": emp.position_title,
        "position_level": emp.position_level,
        "department": emp.department,
        "reports_to": emp.reports_to,
        # Stable hierarchy key for "Manager plus descendants" and direct-report grouping.
        "manager_employee_id": emp.manager_employee_id,
        "dotted_line_to": emp.dotted_line_to,
        "employment_status": emp.employment_status,
        "tenure_years": emp.tenure_years,
        "age": emp.age,
        "gender": emp.gender,
        "olt": bool(emp.olt),
        "rating_overall_current": emp.rating_overall_current,
        "rating_overall_calibrated": emp.rating_overall_calibrated,
        "rating_overall_last_year": emp.rating_overall_last_year,
        "overall_summary_comments": emp.overall_summary_comments,
        "rating_values": emp.rating_values,
        "comments_values": emp.comments_values,
        "rating_team_leadership": emp.rating_team_leadership,
        "comments_team_leadership": emp.comments_team_leadership,
        "rationale": emp.rationale or "",
        "objectives": objectives,
        "initials": initials(emp.employee_name),
        "short_name": short_name(emp.employee_name),
        "tenure_band": tenure_band(emp.tenure_years),
        "depth": depth,
        "depth_label": depth_label,
        "self_overall": self_note(emp.rating_overall_current, "my overall performance"),
        "self_values": self_note(emp.rating_values, "living the CPA Australia Way values"),
        "self_team": self_note(emp.rating_team_leadership, "my team contribution"),
        "updated_at": emp.updated_at,
        "age": emp.age if show_demographics else None,
        "gender": emp.gender if show_demographics else None,
    }


def seed_if_empty(db) -> int:
    from sqlalchemy import select

    existing = db.scalar(select(Employee.employee_id).limit(1))
    if existing:
        return 0
    records = generate_records()
    for rec in records:
        objectives = rec.pop("objectives")
        emp = Employee(**rec)
        db.add(emp)
        for i, obj in enumerate(objectives):
            db.add(
                Objective(
                    employee_id=emp.employee_id,
                    sort_order=i,
                    objective_name=obj["objective_name"],
                    rating=obj["rating"],
                    comments=obj["comments"],
                )
            )
    db.commit()
    return len(records)
