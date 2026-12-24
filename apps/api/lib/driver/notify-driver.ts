import { publishDriverNotice } from "@/lib/driver/publish-driver-notice"
import { prisma } from "@/lib/prisma"
import { notifyUserPush } from "@/lib/push/user-push"

/** An inbox row, a live update for open screens and a push to the driver's phones. `href` is where a tap goes. */
export async function notifyDriver(
  clerkUserId: string,
  { type, title, body, href }: { type: string; title: string; body: string; href: string },
): Promise<void> {
  await prisma.driverNotification.create({ data: { clerk_user_id: clerkUserId, type, title, body } })
  await publishDriverNotice(clerkUserId, type)
  await notifyUserPush("driver", clerkUserId, { title, body, href })
}
