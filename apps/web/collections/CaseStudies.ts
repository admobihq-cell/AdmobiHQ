import type { CollectionConfig } from "payload"

import {
  FORMAT_LABELS,
  INDUSTRY_OPTIONS,
  validateFlightEnd,
  validateImpressions,
} from "@/lib/case-studies/display"
import {
  revalidateCaseStudiesAfterChange,
  revalidateCaseStudiesAfterDelete,
} from "@/lib/payload/revalidate-case-studies"
import { slugFromTitle } from "@/lib/payload/slug-field"

const DEFAULT_HOW_WE_MEASURED =
  "Plays and hours on screen are counted from the vehicles' play records. Impressions are an estimate modelled from traffic data, shown as a likely figure with a low to high range; they are not counted. Plays count plays, not people."

export const CaseStudies: CollectionConfig = {
  slug: "case-studies",
  labels: {
    singular: "Case study",
    plural: "Case studies",
  },
  admin: {
    useAsTitle: "title",
    defaultColumns: ["title", "brandName", "industry", "publishedAt", "updatedAt"],
  },
  versions: {
    drafts: true,
    maxPerDoc: 25,
  },
  access: {
    read: ({ req }) => {
      if (req.user) {
        return true
      }
      return {
        _status: {
          equals: "published",
        },
      }
    },
  },
  hooks: {
    afterChange: [revalidateCaseStudiesAfterChange],
    afterDelete: [revalidateCaseStudiesAfterDelete],
  },
  fields: [
    { name: "title", type: "text", required: true },
    {
      name: "slug",
      type: "text",
      required: true,
      unique: true,
      index: true,
      admin: { position: "sidebar" },
      hooks: { beforeValidate: [slugFromTitle("title")] },
    },
    {
      name: "summary",
      type: "textarea",
      required: true,
      maxLength: 320,
      admin: { description: "Two lines shown on the case studies list." },
    },
    {
      type: "collapsible",
      label: "Client",
      fields: [
        {
          name: "brandName",
          type: "text",
          admin: { description: "Leave blank to keep the client anonymous." },
        },
        { name: "logo", type: "upload", relationTo: "media" },
        {
          name: "clientDescriptor",
          type: "text",
          required: true,
          admin: { description: 'Always shown. e.g. "Furniture retail", or "A Nairobi bank" when anonymous.' },
        },
        { name: "industry", type: "select", required: true, options: INDUSTRY_OPTIONS },
      ],
    },
    { name: "coverImage", type: "upload", relationTo: "media", required: true, label: "Cover image" },
    {
      name: "gallery",
      type: "array",
      fields: [{ name: "image", type: "upload", relationTo: "media", required: true }],
    },
    {
      type: "collapsible",
      label: "Campaign",
      fields: [
        { name: "flightStart", type: "date", required: true },
        {
          name: "flightEnd",
          type: "date",
          required: true,
          validate: (value: unknown, { siblingData }: { siblingData: Record<string, unknown> }) =>
            validateFlightEnd(
              value ? String(value) : null,
              siblingData.flightStart ? String(siblingData.flightStart) : null,
            ),
        },
        {
          name: "format",
          type: "select",
          required: true,
          options: Object.entries(FORMAT_LABELS).map(([value, label]) => ({ value, label })),
        },
        { name: "vehicles", type: "number", min: 1 },
        {
          name: "markets",
          type: "text",
          required: true,
          admin: { description: 'e.g. "Nairobi, Mombasa"' },
        },
      ],
    },
    {
      type: "collapsible",
      label: "Numbers (copy from the client's proof-of-play report)",
      fields: [
        { name: "playsCounted", type: "number", required: true, min: 0, label: "Plays (counted)" },
        { name: "screenHours", type: "number", min: 0, label: "Hours on screen (counted)" },
        {
          name: "impressions",
          type: "group",
          label: "Impressions (estimated)",
          admin: { description: "Fill in all three, or leave all three blank." },
          fields: [
            { name: "low", type: "number", min: 0 },
            {
              name: "likely",
              type: "number",
              min: 0,
              // Group fields can't validate themselves; checking the whole range here
              // still blocks the save and shows the message beside the group.
              validate: (_value: unknown, { siblingData }: { siblingData: Record<string, unknown> }) =>
                validateImpressions(siblingData as Parameters<typeof validateImpressions>[0]),
            },
            { name: "high", type: "number", min: 0 },
          ],
        },
        {
          name: "zones",
          type: "array",
          label: "Plays by zone",
          fields: [
            { name: "zone", type: "text", required: true },
            { name: "plays", type: "number", required: true, min: 0 },
          ],
        },
        {
          name: "statsSource",
          type: "text",
          required: true,
          defaultValue: "Admobi proof-of-play records",
          label: "Source of the numbers",
        },
        { name: "statsCheckedOn", type: "date", required: true, label: "Numbers checked on" },
      ],
    },
    { name: "brief", type: "richText", required: true, label: "The brief" },
    { name: "whatWeRan", type: "richText", required: true, label: "What we ran" },
    {
      name: "quote",
      type: "group",
      label: "Client quote (optional)",
      fields: [
        { name: "text", type: "textarea" },
        {
          name: "name",
          type: "text",
          validate: (value: unknown, { siblingData }: { siblingData: Record<string, unknown> }) =>
            typeof siblingData.text === "string" && siblingData.text.trim() && !(typeof value === "string" && value.trim())
              ? "Add who said it."
              : true,
        },
        { name: "role", type: "text" },
      ],
    },
    {
      name: "howWeMeasured",
      type: "textarea",
      required: true,
      defaultValue: DEFAULT_HOW_WE_MEASURED,
      label: "How we measured",
    },
    {
      name: "publishedAt",
      type: "date",
      required: true,
      admin: { position: "sidebar", date: { pickerAppearance: "dayAndTime" } },
    },
    { name: "seoTitle", type: "text", admin: { position: "sidebar" } },
    { name: "seoDescription", type: "textarea", admin: { position: "sidebar" } },
  ],
}
