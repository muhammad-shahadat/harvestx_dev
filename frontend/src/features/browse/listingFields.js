/** Unit object ({ name_bn, name_en }) from a listing or retail price row. */
export const unitOf = (row) => ({ name_bn: row.unit_name_bn, name_en: row.unit_name_en });

/** Place object for `pickName`, from a row with `<prefix>_name_bn` and `<prefix>_name_en`. */
export const placeOf = (row, prefix) => ({
  name_bn: row[`${prefix}_name_bn`],
  name_en: row[`${prefix}_name_en`],
});
