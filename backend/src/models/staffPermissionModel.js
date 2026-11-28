export const findPermissionsByUserId = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT permission::text AS permission
       FROM staff_permissions
      WHERE user_id = $1
      ORDER BY permission`,
    [userId],
  );
  return rows.map((row) => row.permission);
};
