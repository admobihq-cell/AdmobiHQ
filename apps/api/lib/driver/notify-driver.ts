import { publishDriverNotice } from "@/lib/driver/publish-driver-notice"
import { whoWantsPush } from "@/lib/notifications/wants"
import { prisma } from "@/lib/prisma"
import { notifyUserPush } from "@/lib/push/user-push"

/** An inbox row, a live update for open screens and a push to the driver's phones unless they turned that type off. `href` is where a tap goes. */
export async function notifyDriver(
  clerkUserId: string,
  { type, title, body, href }: { type: string; title: string; body: string; href: string },
): Promise<void> {
  await prisma.driverNotification.create({ data: { clerk_user_id: clerkUserId, type, title, body } })
  await publishDriverNotice(clerkUserId, type)
  const wanting = await whoWantsPush("driver", [clerkUserId], type)
  if (wanting.length > 0) await notifyUserPush("driver", clerkUserId, { title, body, href })
}
