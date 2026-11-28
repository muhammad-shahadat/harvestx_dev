export const pingDatabase = async (client) => {
  await client.query('SELECT 1');
};
