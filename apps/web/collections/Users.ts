import type { Access, CollectionConfig, FieldAccess } from "payload"

// Only admins manage CMS accounts (#199). Editors can still edit content and
// their own account, but not anyone else's, and can't change their own role.
const isAdmin = (user: unknown) => (user as { role?: string } | null)?.role === "admin"
const adminOnly: Access = ({ req }) => isAdmin(req.user)
const adminOnlyField: FieldAccess = ({ req }) => isAdmin(req.user)

export const Users: CollectionConfig = {
  slug: "users",
  admin: {
    useAsTitle: "email",
    defaultColumns: ["email", "role"],
  },
  auth: true,
  access: {
    read: ({ req }) => Boolean(req.user),
    create: adminOnly,
    delete: adminOnly,
    update: ({ req }) => isAdmin(req.user) || (req.user ? { id: { equals: req.user.id } } : false),
  },
  hooks: {
    // The very first account (the create-first-user screen on an empty CMS) is
    // made an admin, or nobody could ever add a second user.
    beforeChange: [
      async ({ data, operation, req }) => {
        if (operation !== "create") return data
        const { totalDocs } = await req.payload.count({ collection: "users", overrideAccess: true, req })
        return totalDocs === 0 ? { ...data, role: "admin" } : data
      },
    ],
  },
  fields: [
    {
      name: "role",
      type: "select",
      required: true,
      defaultValue: "editor",
      saveToJWT: true,
      options: [
        { label: "Admin", value: "admin" },
        { label: "Editor", value: "editor" },
      ],
      access: { create: adminOnlyField, update: adminOnlyField },
      admin: { description: "Admins can add, remove and edit other CMS users." },
    },
  ],
}
