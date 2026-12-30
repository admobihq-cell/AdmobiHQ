import * as React from "react"
import { Body, Container, Head, Html, Img, Link, Preview, Section, Text } from "react-email"

import { emailStyles } from "../theme"
import { Footer } from "./Footer"

type EmailLayoutProps = {
  preview: string
  children: React.ReactNode
  reason?: string
  questions?: React.ReactNode
}

/** Outer shell: cream canvas, logo, one card, footer. The container is fluid
 * on phones and capped at 560px on laptops. */
export function EmailLayout({ preview, children, reason, questions }: EmailLayoutProps) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={emailStyles.main}>
        <Container style={emailStyles.container}>
          <Section style={emailStyles.header}>
            <Link href="https://admobihq.com" style={{ textDecoration: "none" }}>
              <table
                role="presentation"
                align="center"
                cellPadding={0}
                cellSpacing={0}
                border={0}
                style={{ margin: "0 auto" }}
              >
                <tbody>
                  <tr>
                    <td style={{ paddingRight: "10px", verticalAlign: "middle" }}>
                      <Img
                        src="https://admobihq.com/brand/logo-mark.png"
                        width={40}
                        height={22}
                        alt="Admobi"
                        style={{ display: "block" }}
                      />
                    </td>
                    <td style={{ verticalAlign: "middle" }}>
                      <Text style={emailStyles.brand}>Admobi</Text>
                    </td>
                  </tr>
                </tbody>
              </table>
            </Link>
          </Section>

          <Section style={emailStyles.content}>{children}</Section>

          <Footer reason={reason} questions={questions} />
        </Container>
      </Body>
    </Html>
  )
}
