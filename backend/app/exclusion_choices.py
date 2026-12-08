"""Recover saved choices without altering the effective historical exclusions."""


def recover_choices(hidden, events):
    choices = {}
    for action, detail in events:
        root = detail.get("employee_id")
        if not isinstance(root, str):
            continue
        if action == "session_hide":
            choice = choices.setdefault(root, {"hide_self": False, "team": set()})
            if detail.get("scope") == "team":
                choice["team"].update(set(detail.get("employee_ids", [])) - {root})
                if detail.get("include_self", True):
                    choice["hide_self"] = True
            else:
                choice["hide_self"] = True
        elif action == "session_restore":
            for employee_id, choice in choices.items():
                if employee_id == root:
                    choice["hide_self"] = False
                choice["team"].discard(root)
    covered = set()
    result = []
    for root, choice in choices.items():
        hide_self = choice["hide_self"] and root in hidden
        team = choice["team"] & hidden
        if hide_self or team:
            result.append({"employee_id": root, "hide_self": hide_self, "team_employee_ids": sorted(team)})
            covered.update(team)
            if hide_self:
                covered.add(root)
    result.extend({"employee_id": root, "hide_self": True, "team_employee_ids": []} for root in sorted(hidden - covered))
    return result
