"""Convert the FSANZ AFCD Release 3 nutrient workbook into the app's lookup data."""

from argparse import ArgumentParser
import json
from math import isfinite
from pathlib import Path

from openpyxl import load_workbook


SOURCE = "https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd/data-files"
LICENCE = "https://www.foodstandards.gov.au/science-data/monitoringnutrients/afcd/datauserlicenceagreement"
LIMITATIONS = (
    "There are limitations associated with food composition databases. Food composition data used in the "
    "database or databases may represent an average of the nutrient content of a particular sample of foods "
    "and ingredients, determined at a particular time. The nutrient composition of foods and ingredients "
    "can vary substantially between batches and brands because of a number of factors, including changes "
    "in season, processing practices and ingredient source, and methods of calculation."
)


def read_profiles(sheet):
    rows = sheet.values
    next(rows)
    next(rows)
    headings = [" ".join((value or "").split()) for value in next(rows)]
    columns = [
        headings.index("Public Food Key"),
        headings.index("Food Name"),
        headings.index("Energy with dietary fibre, equated (kJ)"),
        headings.index("Protein (g)"),
        headings.index("Available carbohydrate, with sugar alcohols (g)"),
        headings.index("Fat, total (g)"),
    ]
    profiles = {}
    for row in rows:
        key, name, *values = [row[column] for column in columns]
        if key is None:
            continue
        if not isinstance(key, str) or not isinstance(name, str) or key in profiles:
            raise ValueError(f"Invalid or duplicate food in {sheet.title}: {key!r}")
        if any(not isinstance(value, (int, float)) or not isfinite(value) or value < 0 for value in values):
            raise ValueError(f"Unexpected nutrient values for {key} in {sheet.title}")
        profiles[key] = (name, values)
    return profiles


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    workbook = load_workbook(args.workbook, read_only=True, data_only=True)
    try:
        mass = read_profiles(workbook["All solids & liquids per 100 g"])
        volume = read_profiles(workbook["Liquids only per 100 mL"])
    finally:
        workbook.close()
    if len(mass) != 1588 or len(volume) != 213 or not volume.keys() <= mass.keys():
        raise ValueError("The workbook does not match the expected AFCD Release 3 coverage")

    metadata = {
        "title": "Australian Food Composition Database, Release 3",
        "attribution": "© Food Standards Australia New Zealand (FSANZ).",
        "source": SOURCE,
        "licence": LICENCE,
        "adaptation": (
            "Selected food identifiers, names, energy, protein, available carbohydrate including sugar "
            "alcohols, and total fat were extracted and reformatted from the AFCD nutrient workbook. "
            "Nutrition tuples are [kilojoules, protein g, available carbohydrate g, fat g]. "
            "Each row contains the food ID, name, per-100-g tuple and optional per-100-mL tuple."
        ),
        "region": "This dataset is based on Australian data, which may not be appropriate for use in other countries.",
        "limitations": LIMITATIONS,
    }
    foods = []
    for key, (name, per_100_g) in sorted(mass.items()):
        food = [key, name, per_100_g]
        if key in volume:
            volume_name, per_100_ml = volume[key]
            if name != volume_name:
                raise ValueError(f"Mismatched name for {key}")
            food.append(per_100_ml)
        foods.append(food)
    header = json.dumps(metadata, ensure_ascii=False, indent=2)
    entries = ",\n".join("    " + json.dumps(food, ensure_ascii=False) for food in foods)
    args.output.write_text(header[:-2] + ',\n  "foods": [\n' + entries + '\n  ]\n}\n', encoding="utf-8")
    print(f"Wrote {len(foods)} foods, including {len(volume)} with per-100-mL values.")


if __name__ == "__main__":
    main()
