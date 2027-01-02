import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query"
import type { OpsClient } from "@workspace/ops-api-client"
import type { OpsMediaAssetDto, OpsMediaUpdateInput } from "@workspace/ops-contracts"
import type { MediaListParams } from "@workspace/ops-contracts/customer-paths"

import { useOpsClient } from "@/lib/ops-client"
import { sizeProblem, type PickedFile } from "@/lib/pick-artwork"

/** Root query key of the ops Media Manager. */
export const OPS_MEDIA_KEY = ["ops-media"] as const

export function useOpsMedia(params: MediaListParams) {
  const client = useOpsClient()
  return useQuery({
    queryKey: [...OPS_MEDIA_KEY, "files", params],
    queryFn: () => client.media.list(params),
    // Keeps the files on screen while the next page or filter loads.
    placeholderData: keepPreviousData,
    // A greeting or booking made a moment ago must show in "used in" before someone deletes its file.
    staleTime: 0,
  })
}

export function useOpsMediaFolders() {
  const client = useOpsClient()
  return useQuery({ queryKey: [...OPS_MEDIA_KEY, "folders"], queryFn: () => client.media.folders.list() })
}

/** A change to the library. It reloads what is on screen either way; the screen says what went wrong. */
function useMediaChange<V, R>(run: (client: OpsClient, variables: V) => Promise<R>) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  return useMutation({
    // Offline it fails at once, instead of waiting in a sheet.
    networkMode: "always",
    mutationFn: (variables: V) => run(client, variables),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY }),
  })
}

export const useUploadOpsMedia = () =>
  useMediaChange(async (client, { file, folderId }: { file: PickedFile; folderId: number | null }) => {
    const tooBig = sizeProblem(file)
    if (tooBig) throw new Error(tooBig)
    return client.media.upload(file, folderId)
  })
export const useUpdateOpsMedia = () => useMediaChange((client, { id, ...body }: { id: number } & OpsMediaUpdateInput) => client.media.update(id, body))
export const useDeleteOpsMedia = () => useMediaChange((client, id: number) => client.media.remove(id))
export const useCreateOpsMediaFolder = () => useMediaChange((client, name: string) => client.media.folders.create(name))
export const useRenameOpsMediaFolder = () => useMediaChange((client, { id, name }: { id: number; name: string }) => client.media.folders.rename(id, name))
export const useDeleteOpsMediaFolder = () => useMediaChange((client, id: number) => client.media.folders.remove(id))

/** Flips the star in the cache straight away, so it answers the tap. */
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
    onError: (_error, { id, starred }) => show(id, !starred),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY }),
  })
}
