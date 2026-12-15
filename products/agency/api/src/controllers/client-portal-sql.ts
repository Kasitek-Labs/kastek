/** Exact queries from the source controller. */
export const SQL = {
  get_overview: [
    "\n        SELECT\n            (\n                SELECT COUNT(*)\n                FROM tenant_client_users\n                WHERE workspace_id = $1 AND tenant_client_id = $2 AND status = 'active'\n            ) AS total_users\n        ",
  ],
} as const;
