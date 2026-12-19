import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Hand-written, same reason as 20261003_120000_help_category_kind. Every
// account that exists today becomes an admin, so nobody loses user management;
// accounts created from now on default to editor (#199).
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   DO $$ BEGIN
     CREATE TYPE "cms"."enum_users_role" AS ENUM('admin', 'editor');
   EXCEPTION WHEN duplicate_object THEN NULL;
   END $$;
   ALTER TABLE "cms"."users" ADD COLUMN IF NOT EXISTS "role" "cms"."enum_users_role" DEFAULT 'admin' NOT NULL;
   ALTER TABLE "cms"."users" ALTER COLUMN "role" SET DEFAULT 'editor';`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "cms"."users" DROP COLUMN IF EXISTS "role";
   DROP TYPE IF EXISTS "cms"."enum_users_role";`)
}
