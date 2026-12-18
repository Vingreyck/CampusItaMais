CREATE TABLE "agenda" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"date" date NOT NULL,
	"time" text DEFAULT '' NOT NULL,
	"with_whom" text NOT NULL,
	"sector" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'agendada' NOT NULL,
	"result" text DEFAULT '' NOT NULL,
	"closed_at" timestamp with time zone,
	"created_by_id" uuid,
	"created_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "personal_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"text" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "access_keys" ADD COLUMN "role" text DEFAULT 'equipe' NOT NULL;--> statement-breakpoint
ALTER TABLE "agenda" ADD CONSTRAINT "agenda_created_by_id_access_keys_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."access_keys"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_items" ADD CONSTRAINT "personal_items_owner_id_access_keys_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."access_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agenda_date_idx" ON "agenda" USING btree ("date");--> statement-breakpoint
CREATE INDEX "personal_items_owner_idx" ON "personal_items" USING btree ("owner_id");