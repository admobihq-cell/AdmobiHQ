import type { ReactElement } from "react"
import { render } from "react-email"

/** Render a block (or whole email) to the HTML string a recipient would get. */
export async function renderBlock(element: ReactElement): Promise<string> {
  return render(element)
}
