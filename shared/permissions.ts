// Same keys as the first version, so existing roles can be imported unchanged.
export const PERMISSIONS = [
  "DASHBOARD_VIEW",
  "FILES_VIEW",
  "FILES_UPLOAD",
  "FILES_UPDATE",
  "FILES_DELETE",
  "FOLDERS_VIEW",
  "FOLDERS_CREATE",
  "FOLDERS_UPDATE",
  "FOLDERS_DELETE",
  "FILTERS_VIEW",
  "FILTERS_CREATE",
  "FILTERS_UPDATE",
  "FILTERS_DELETE",
  "USERS_VIEW",
  "USERS_CREATE",
  "USERS_UPDATE",
  "USERS_DELETE",
  "ROLES_VIEW",
  "ROLES_CREATE",
  "ROLES_UPDATE",
  "ROLES_DELETE",
  "DATA_MANAGE",
  "AUDIT_VIEW",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const SUPER_ADMIN = "SUPERADMIN";

/** Giving a right also gives the rights it needs to work. */
const NEEDS: Partial<Record<Permission, Permission[]>> = {
  FILES_VIEW: ["FILTERS_VIEW"],
  FILES_UPLOAD: ["FILES_VIEW", "FILTERS_VIEW"],
  FILES_UPDATE: ["FILES_VIEW", "FILTERS_VIEW"],
  FILES_DELETE: ["FILES_VIEW", "FILTERS_VIEW"],
  FOLDERS_CREATE: ["FOLDERS_VIEW"],
  FOLDERS_UPDATE: ["FOLDERS_VIEW"],
  FOLDERS_DELETE: ["FOLDERS_VIEW"],
  FILTERS_CREATE: ["FILTERS_VIEW"],
  FILTERS_UPDATE: ["FILTERS_VIEW"],
  FILTERS_DELETE: ["FILTERS_VIEW"],
  USERS_CREATE: ["USERS_VIEW", "ROLES_VIEW"],
  USERS_UPDATE: ["USERS_VIEW", "ROLES_VIEW"],
  USERS_DELETE: ["USERS_VIEW"],
  ROLES_CREATE: ["ROLES_VIEW"],
  ROLES_UPDATE: ["ROLES_VIEW"],
  ROLES_DELETE: ["ROLES_VIEW"],
};

export function withNeeded(perms: Iterable<string>): Permission[] {
  const out = new Set<Permission>();
  for (const p of perms) {
    if (!(PERMISSIONS as readonly string[]).includes(p)) continue;
    out.add(p as Permission);
    for (const n of NEEDS[p as Permission] ?? []) out.add(n);
  }
  return PERMISSIONS.filter((p) => out.has(p));
}

/** Removing a right also removes the rights that depend on it. */
export function withoutPermission(perms: Iterable<string>, removed: Permission): Permission[] {
  const keep = new Set(perms);
  keep.delete(removed);
  for (const p of PERMISSIONS) if (NEEDS[p]?.includes(removed)) keep.delete(p);
  return PERMISSIONS.filter((p) => keep.has(p));
}

export const RIGHTS: { group: string; rows: [Permission, string, string][] }[] = [
  {
    group: "Fichiers",
    rows: [
      ["FILES_VIEW", "Rechercher et consulter", "Trouver, lire, imprimer et télécharger"],
      ["FILES_UPLOAD", "Ajouter des fichiers", ""],
      ["FILES_UPDATE", "Modifier les fichiers", "Changer le nom, le dossier, les mots-clés"],
      ["FILES_DELETE", "Supprimer des fichiers", "Ils restent 30 jours dans la corbeille"],
    ],
  },
  {
    group: "Dossiers",
    rows: [
      ["FOLDERS_VIEW", "Voir les dossiers", ""],
      ["FOLDERS_CREATE", "Créer des dossiers", ""],
      ["FOLDERS_UPDATE", "Renommer et déplacer", ""],
      ["FOLDERS_DELETE", "Supprimer des dossiers", "Seulement les dossiers vides"],
    ],
  },
  {
    group: "Filtres et groupes",
    rows: [
      ["FILTERS_VIEW", "Voir les mots-clés et groupes", "Nécessaire pour la recherche"],
      ["FILTERS_CREATE", "Créer des mots-clés et groupes", ""],
      ["FILTERS_UPDATE", "Modifier les mots-clés et groupes", ""],
      ["FILTERS_DELETE", "Supprimer des mots-clés et groupes", ""],
    ],
  },
  {
    group: "Utilisateurs",
    rows: [
      ["USERS_VIEW", "Voir les utilisateurs", ""],
      ["USERS_CREATE", "Ajouter un utilisateur", ""],
      ["USERS_UPDATE", "Modifier un utilisateur", "Nom, mot de passe, rôle"],
      ["USERS_DELETE", "Supprimer un utilisateur", ""],
    ],
  },
  {
    group: "Rôles et application",
    rows: [
      ["ROLES_VIEW", "Voir les rôles", ""],
      ["ROLES_CREATE", "Créer un rôle", ""],
      ["ROLES_UPDATE", "Changer les droits d'un rôle", ""],
      ["ROLES_DELETE", "Supprimer un rôle", ""],
      ["DASHBOARD_VIEW", "Voir le tableau de bord", ""],
      ["DATA_MANAGE", "Gérer les sauvegardes et les paramètres", "Une sauvegarde contient tous les documents"],
      ["AUDIT_VIEW", "Consulter le journal d'activité", "Qui a fait quoi, et quand"],
    ],
  },
];

export const roleLabel = (name: string) => (name === SUPER_ADMIN ? "Super administrateur" : name);
