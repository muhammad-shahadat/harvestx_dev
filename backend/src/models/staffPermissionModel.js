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

// Permissions already held keep their first grant.
export const insertPermissions = async (client, { userId, permissions, grantedBy }) => {
  await client.query(
    `INSERT INTO staff_permissions (user_id, permission, granted_by)
     SELECT $1, unnest($2::staff_permission[]), $3
     ON CONFLICT (user_id, permission) DO NOTHING`,
    [userId, permissions, grantedBy],
  );
};

export const deletePermissionsNotIn = async (client, userId, permissions) => {
  await client.query(
    'DELETE FROM staff_permissions WHERE user_id = $1 AND permission <> ALL($2::staff_permission[])',
    [userId, permissions],
  );
};

// Every value the schema knows, for the first administrator.
export const insertAllPermissions = async (client, userId) => {
  await client.query(
    `INSERT INTO staff_permissions (user_id, permission)
     SELECT $1, unnest(enum_range(NULL::staff_permission))`,
    [userId],
  );
};

// FR-37a: the staff who hold a duty and may act on it now, for notices such as FR-17c.
export const findActiveStaffIdsWithPermission = async (client, permission) => {
  const { rows } = await client.query(
    `SELECT u.id
       FROM staff_permissions sp
       JOIN users u ON u.id = sp.user_id
      WHERE sp.permission = $1::staff_permission
        AND u.role IN ('admin', 'logistics_operator') AND u.account_status = 'active'
      ORDER BY u.id`,
    [permission],
  );
  return rows.map((row) => row.id);
};
