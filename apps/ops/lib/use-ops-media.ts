"use client"

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query"
import { toast } from "sonner"

import { type OpsMediaAssetDto, type OpsMediaUpdateInput } from "@workspace/ops-contracts"
import type { MediaListParams } from "@workspace/ops-contracts/customer-paths"
import { formatApiError, type OpsClient } from "@workspace/ops-api-client"

import { useOpsClient } from "@/lib/ops-client"

/** Root query key of the ops Media Manager. */
export const OPS_MEDIA_KEY = ["ops-media"] as const

export function useOpsMedia(params: MediaListParams) {
  const client = useOpsClient()
  return useQuery({
    queryKey: [...OPS_MEDIA_KEY, "files", params],
    queryFn: () => client.media.list(params),
    // Keeps the grid on screen while the next page or filter loads.
    placeholderData: keepPreviousData,
    // A greeting or booking made a moment ago must show in "used in" before someone deletes its file.
    staleTime: 0,
  })
}

export function useOpsMediaFolders() {
  const client = useOpsClient()
  return useQuery({ queryKey: [...OPS_MEDIA_KEY, "folders"], queryFn: () => client.media.folders.list() })
}

/** A change to the library: says what went wrong, and reloads what is on screen either way. */
function useMediaChange<V, R>(run: (client: OpsClient, variables: V) => Promise<R>, done?: (result: R) => string) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  return useMutation({
    // Offline it fails at once, instead of waiting in a dialog that can't be closed.
    networkMode: "always",
    mutationFn: (variables: V) => run(client, variables),
    onSuccess: (result) => {
      if (done) toast.success(done(result))
    },
    onError: (error) => toast.error(formatApiError(error)),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY }),
  })
}

export const useUploadOpsMedia = () =>
  useMediaChange(
    (client, { file, folderId }: { file: File; folderId: number | null }) => client.media.upload(file, folderId),
    (file) => `"${file.name}" added to Media Manager`,
  )
export const useUpdateOpsMedia = () => useMediaChange((client, { id, ...body }: { id: number } & OpsMediaUpdateInput) => client.media.update(id, body))
export const useDeleteOpsMedia = () => useMediaChange((client, id: number) => client.media.remove(id), () => "File deleted")
export const useCreateOpsMediaFolder = () => useMediaChange((client, name: string) => client.media.folders.create(name))
export const useRenameOpsMediaFolder = () => useMediaChange((client, { id, name }: { id: number; name: string }) => client.media.folders.rename(id, name))
export const useDeleteOpsMediaFolder = () => useMediaChange((client, id: number) => client.media.folders.remove(id), () => "Folder deleted")

/** Flips the star in the cache straight away, so it answers the click. */
export function useStarOpsMedia() {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const filesKey: QueryKey = [...OPS_MEDIA_KEY, "files"]
  const show = (id: number, starred: boolean) =>
    queryClient.setQueriesData<{ items: OpsMediaAssetDto[] }>({ queryKey: filesKey }, (page) =>
      page && { ...page, items: page.items.map((file) => (file.id === id ? { ...file, starred } : file)) },
    )
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, starred }: { id: number; starred: boolean }) => client.media.star(id, starred),
    onMutate: ({ id, starred }) => show(id, starred),
    onError: (error, { id, starred }) => {
      show(id, !starred)
      toast.error(formatApiError(error))
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY }),
  })
}
