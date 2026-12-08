"""Small generated import scenarios; no employee extracts or corporate addresses."""
import csv
import io
from app.prototype import fixture


def imported_fixture():
    workforce, pdp = [list(csv.DictReader(io.StringIO(data.decode()))) for data in fixture()]
    for index, row in enumerate(workforce):
        for key, value in row.items():
            row[key] = value.replace("DEMO-", "QA-")
        row["Gender"] = "Female" if index % 2 else "Male"
        row["Date of Birth"] = "1990-01-01" if index else ""
    positions = {row["User/Employee ID"]: row["Position ID"] for row in workforce}
    for row in workforce:
        row["Manager Position ID"] = positions.get(row["Manager Employee ID"], "")
    rows = []
    for row in pdp:
        for key, value in row.items():
            row[key] = value.replace("DEMO-", "QA-")
        if row["Employee User ID"] != "QA-HR":
            rows.append(row)
    # Two unknown employees require explicit reconciliation. One employee has no PDP.
    for employee in ["QA-UNMATCHED-1", "QA-UNMATCHED-2"]:
        rows.append({**rows[0], "Employee User ID": employee})
    rows.append({**rows[0], "Comment Owner User ID": "QA-CEO", "Manager Comment": "Second fictional reviewer contribution"})
    encoded = []
    for data in [workforce, rows]:
        stream = io.StringIO(newline="")
        writer = csv.DictWriter(stream, fieldnames=list(data[0]))
        writer.writeheader(); writer.writerows(data)
        encoded.append(stream.getvalue().encode())
    return tuple(encoded)
