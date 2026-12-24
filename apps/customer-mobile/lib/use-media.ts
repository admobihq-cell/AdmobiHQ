import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import type { PickedCreative } from "@/lib/campaigns-client"
import {
  MEDIA_FOLDERS_QUERY_KEY,
  MEDIA_QUERY_KEY,
  createMediaFolder,
  deleteMedia,
  deleteMediaFolder,
  listMedia,
  listMediaFolders,
  moveMedia,
  renameMedia,
  renameMediaFolder,
  setMediaStar,
  uploadMedia,
  type MediaListParams,
  type MediaPage,
} from "@/lib/media-client"

export function useMedia(params: MediaListParams, { enabled = true }: { enabled?: boolean } = {}) {
  const getToken = useTokenGetter()
  return useQuery({
    queryKey: [...MEDIA_QUERY_KEY, params],
    queryFn: () => listMedia(getToken, params),
    enabled,
    // Keeps the grid on screen while the next page or filter loads.
    placeholderData: keepPreviousData,
  })
}

function useInvalidateMedia() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: MEDIA_QUERY_KEY })
}

export function useUploadMedia() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidateMedia()
  return useMutation({
    mutationFn: ({ file, folderId }: { file: PickedCreative; folderId: number | null }) =>
      uploadMedia(getToken, file, folderId),
    onSuccess: invalidate,
  })
}

export function useRenameMedia() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidateMedia()
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => renameMedia(getToken, id, name),
    onSuccess: invalidate,
  })
}

export function useMoveMedia() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidateMedia()
  return useMutation({
    mutationFn: ({ id, folderId }: { id: number; folderId: number | null }) =>
      moveMedia(getToken, id, folderId),
    onSuccess: invalidate,
  })
}

/** Flips the star in the cache straight away, so it answers the click. */
export function useToggleMediaStar() {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const invalidate = useInvalidateMedia()

  function patchStar(id: number, starred: boolean) {
    queryClient.setQueriesData({ queryKey: MEDIA_QUERY_KEY }, (data: unknown) => {
      if (!data || typeof data !== "object" || !("items" in data)) return data
      const page = data as MediaPage
      return {
        ...page,
        items: page.items.map((item) => (item.id === id ? { ...item, starred } : item)),
      }
    })
  }

  return useMutation({
    mutationFn: ({ id, starred }: { id: number; starred: boolean }) =>
      setMediaStar(getToken, id, starred),
    onMutate: ({ id, starred }) => patchStar(id, starred),
    onError: (_error, { id, starred }) => patchStar(id, !starred),
    onSettled: invalidate,
  })
}

export function useMediaFolders({ enabled = true }: { enabled?: boolean } = {}) {
  const getToken = useTokenGetter()
  return useQuery({
    queryKey: MEDIA_FOLDERS_QUERY_KEY,
    queryFn: () => listMediaFolders(getToken),
    enabled,
  })
}

export function useCreateMediaFolder() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidateMedia()
  return useMutation({
    mutationFn: (name: string) => createMediaFolder(getToken, name),
    onSuccess: invalidate,
  })
}

export function useRenameMediaFolder() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidateMedia()
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      renameMediaFolder(getToken, id, name),
    onSuccess: invalidate,
  })
}

export function useDeleteMediaFolder() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidateMedia()
  return useMutation({
    mutationFn: (id: number) => deleteMediaFolder(getToken, id),
    onSuccess: invalidate,
  })
}

/** A 409 carries the server's sentence naming the campaigns still using the
 * file, so show `error.message` as it is. */
export function useDeleteMedia() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidateMedia()
  return useMutation({
    mutationFn: (id: number) => deleteMedia(getToken, id),
    onSuccess: invalidate,
  })
}
