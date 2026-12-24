import { useEffect, useState } from "react"

/** What's in a search box, and the same words once typing has paused: `query` is what to ask the API. */
export function useSearch() {
  const [text, setText] = useState("")
  const [query, setQuery] = useState("")
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text])
  return { text, setText, query }
}
