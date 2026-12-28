import { useEffect, useState } from "react"
import { View } from "react-native"
import { Screen, Text } from "@workspace/mobile-ui"
import { clearBlankFields } from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useQueryClient } from "@tanstack/react-query"

import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { SkeletonFormRecord } from "@/components/app/skeleton"
import { EntityFormScreen } from "@/components/entity/EntityFormScreen"
import { getEntityFormConfig, type EntityKey } from "@/lib/entity-form-config"
import { formatOpsError } from "@/lib/format-error"
import { useOpsClient, API_URL } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { entityKeys } from "@/lib/query-keys"
import { spacing, typography, useThemedStyles } from "@/lib/theme"

type EntityFormRouteProps = {
  entity: EntityKey
  mode: "create" | "edit"
}

export function EntityFormRoute({ entity, mode }: EntityFormRouteProps) {
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const config = getEntityFormConfig(entity)
  usePageHeader(`${mode === "create" ? "New" : "Edit"} ${config?.singular.toLowerCase() ?? "record"}`)
  const { id: rawId } = useLocalSearchParams<{ id: string }>()
  const id = Number.parseInt(rawId ?? "", 10)
  const [initialValues, setInitialValues] = useState<Record<string, string> | null>(
    mode === "create" ? (config?.defaultValues ?? {}) : null,
  )
  const [loading, setLoading] = useState(mode === "edit")
  const [saving, setSaving] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const styles = useThemedStyles((c) => ({
    centered: {
      flex: 1,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      backgroundColor: c.bg,
      padding: spacing.lg,
    },
    errorTitle: {
      ...typography.section,
      color: c.text,
      marginBottom: spacing.xs,
    },
    errorBody: {
      ...typography.body,
      color: c.mutedForeground,
      textAlign: "center" as const,
    },
  }))

  useEffect(() => {
    if (mode !== "edit" || !config) return
    if (!Number.isFinite(id) || id <= 0) {
      setError("Invalid record id")
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)
    void (async () => {
      try {
        const record = await config.get(client, id)
        setInitialValues(config.fromRecord(record as never))
      } catch (err) {
        setError(formatOpsError(err, API_URL))
      } finally {
        setLoading(false)
      }
    })()
  }, [mode, config, client, id, attempt])

  if (!config) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Screen not found</Text>
        <Text style={styles.errorBody}>
          {`"${entity}" isn't a recognized record type. Go back and try again.`}
        </Text>
      </View>
    )
  }

  if (loading) return <SkeletonFormRecord />
  if (initialValues == null) {
    return (
      <Screen>
        <ApiErrorBanner
          message={error ?? "This record isn't available right now."}
          onRetry={id > 0 ? () => setAttempt((n) => n + 1) : undefined}
        />
      </Screen>
    )
  }

  const handleSubmit = async (values: Record<string, string>) => {
    setSaving(true)
    setError(null)
    setFieldErrors({})

    const payload = mode === "create" ? config.toPayload(values) : clearBlankFields(config.toPayload(values))
    const validation =
      mode === "create"
        ? config.validateCreate(payload)
        : config.validateUpdate(payload)

    if (validation.message) {
      setError(validation.message)
      setFieldErrors(validation.fieldErrors)
      setSaving(false)
      return
    }

    try {
      if (mode === "create") {
        await config.create(client, payload)
      } else {
        await config.update(client, id, payload)
      }
      // The list/detail/dashboard screens we're returning to read from React
      // Query's cache, which has no way to know this write happened.
      void queryClient.invalidateQueries({ queryKey: entityKeys.all(entity) })
      router.back()
    } catch (err) {
      setError(formatOpsError(err, API_URL))
    } finally {
      setSaving(false)
    }
  }

  return (
    <EntityFormScreen
      fields={config.fields}
      initialValues={initialValues}
      submitLabel={mode === "create" ? "Create" : "Save changes"}
      saving={saving}
      error={error}
      fieldErrors={fieldErrors}
      onDismissError={() => {
        setError(null)
        setFieldErrors({})
      }}
      onSubmit={handleSubmit}
    />
  )
}
