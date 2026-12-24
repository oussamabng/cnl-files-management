// The shape of the tables, as they come out of the database.
export type UserRow = {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  password: string;
  created_at: string;
  must_change_password: number;
};
export type RoleRow = { id: string; name: string; description: string | null; created_at: string };
export type NodeRow = { id: string; name: string; parent_id: string | null; created_at: string; updated_at: string };
export type FileRow = {
  id: string;
  name: string;
  objet: string | null;
  folder_id: string | null;
  date_texte: string | null;
  commentaire: string | null;
  /** Name on the disk, in "documents"; null when the file itself is lost. */
  stored_name: string | null;
  size: number;
  sha256: string | null;
  created_at: string;
  updated_at: string;
};
export type TrashRow = {
  id: string;
  name: string;
  stored_name: string | null;
  size: number;
  /** What is needed to put the document back (JSON, see TrashedFile). */
  data: string;
  deleted_at: string;
  deleted_by: string | null;
};
export type TrashedFile = FileRow & { folderPath: string[]; keywordIds: string[]; themeIds: string[] };
export type AuditRow = {
  id: number;
  at: string;
  user_id: string | null;
  user_name: string;
  ip: string;
  action: string;
  target: string | null;
  detail: string | null;
};
