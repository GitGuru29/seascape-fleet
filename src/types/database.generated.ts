export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      asset_type_templates: {
        Row: {
          asset_type: Database["public"]["Enums"]["asset_type"]
          template_id: string
        }
        Insert: {
          asset_type: Database["public"]["Enums"]["asset_type"]
          template_id: string
        }
        Update: {
          asset_type?: Database["public"]["Enums"]["asset_type"]
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_type_templates_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "checklist_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      assignments: {
        Row: {
          cancelled_at: string | null
          id: string
          supervisor_id: string
          valid_from: string
          valid_until: string | null
          vehicle_id: string
          version: number
        }
        Insert: {
          cancelled_at?: string | null
          id?: string
          supervisor_id: string
          valid_from: string
          valid_until?: string | null
          vehicle_id: string
          version?: number
        }
        Update: {
          cancelled_at?: string | null
          id?: string
          supervisor_id?: string
          valid_from?: string
          valid_until?: string | null
          vehicle_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "assignments_supervisor_id_fkey"
            columns: ["supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: number
          metadata: Json
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: never
          metadata?: Json
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: never
          metadata?: Json
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      category_templates: {
        Row: {
          category: string
          template_id: string
        }
        Insert: {
          category: string
          template_id: string
        }
        Update: {
          category?: string
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_templates_category_template_id_fkey"
            columns: ["category", "template_id"]
            isOneToOne: false
            referencedRelation: "checklist_templates"
            referencedColumns: ["category", "id"]
          },
        ]
      }
      checklist_items: {
        Row: {
          allow_na: boolean
          id: string
          invert_polarity: boolean
          item_code: string
          label_en: string
          label_si: string | null
          photo_required_on_defect: boolean
          required: boolean
          review_note: string | null
          section: string
          sort_order: number
          template_id: string
        }
        Insert: {
          allow_na?: boolean
          id?: string
          invert_polarity?: boolean
          item_code: string
          label_en: string
          label_si?: string | null
          photo_required_on_defect?: boolean
          required?: boolean
          review_note?: string | null
          section: string
          sort_order: number
          template_id: string
        }
        Update: {
          allow_na?: boolean
          id?: string
          invert_polarity?: boolean
          item_code?: string
          label_en?: string
          label_si?: string | null
          photo_required_on_defect?: boolean
          required?: boolean
          review_note?: string | null
          section?: string
          sort_order?: number
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_items_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "checklist_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_templates: {
        Row: {
          answer_style: string
          category: string
          code: string
          demo_only: boolean
          id: string
          meter_type: string
          published_at: string | null
          title: string
          version: number
        }
        Insert: {
          answer_style?: string
          category: string
          code: string
          demo_only?: boolean
          id?: string
          meter_type?: string
          published_at?: string | null
          title: string
          version: number
        }
        Update: {
          answer_style?: string
          category?: string
          code?: string
          demo_only?: boolean
          id?: string
          meter_type?: string
          published_at?: string | null
          title?: string
          version?: number
        }
        Relationships: []
      }
      daily_schedule_snapshots: {
        Row: {
          captured_at: string
          captured_by: string
          exempt_reason: string | null
          expected: boolean
          id: string
          schedule_date: string
          site_id: string
          site_name_snapshot: string
          vehicle_fleet_code_snapshot: string | null
          vehicle_id: string
          vehicle_registration_snapshot: string
        }
        Insert: {
          captured_at?: string
          captured_by: string
          exempt_reason?: string | null
          expected?: boolean
          id?: string
          schedule_date: string
          site_id: string
          site_name_snapshot: string
          vehicle_fleet_code_snapshot?: string | null
          vehicle_id: string
          vehicle_registration_snapshot: string
        }
        Update: {
          captured_at?: string
          captured_by?: string
          exempt_reason?: string | null
          expected?: boolean
          id?: string
          schedule_date?: string
          site_id?: string
          site_name_snapshot?: string
          vehicle_fleet_code_snapshot?: string | null
          vehicle_id?: string
          vehicle_registration_snapshot?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_schedule_snapshots_captured_by_fkey"
            columns: ["captured_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_schedule_snapshots_schedule_date_site_id_fkey"
            columns: ["schedule_date", "site_id"]
            isOneToOne: false
            referencedRelation: "schedule_days"
            referencedColumns: ["schedule_date", "site_id"]
          },
          {
            foreignKeyName: "daily_schedule_snapshots_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_schedule_snapshots_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      defect_events: {
        Row: {
          actor_id: string
          created_at: string
          defect_id: string
          id: number
          new_state: Database["public"]["Enums"]["defect_state"]
          note: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          defect_id: string
          id?: never
          new_state: Database["public"]["Enums"]["defect_state"]
          note: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          defect_id?: string
          id?: never
          new_state?: Database["public"]["Enums"]["defect_state"]
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "defect_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "defect_events_defect_id_fkey"
            columns: ["defect_id"]
            isOneToOne: false
            referencedRelation: "defects"
            referencedColumns: ["id"]
          },
        ]
      }
      defects: {
        Row: {
          created_at: string
          id: string
          inspection_id: string
          item_id: string
          state: Database["public"]["Enums"]["defect_state"]
        }
        Insert: {
          created_at?: string
          id?: string
          inspection_id: string
          item_id: string
          state?: Database["public"]["Enums"]["defect_state"]
        }
        Update: {
          created_at?: string
          id?: string
          inspection_id?: string
          item_id?: string
          state?: Database["public"]["Enums"]["defect_state"]
        }
        Relationships: [
          {
            foreignKeyName: "defects_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "defects_inspection_id_item_id_fkey"
            columns: ["inspection_id", "item_id"]
            isOneToOne: true
            referencedRelation: "inspection_responses"
            referencedColumns: ["inspection_id", "item_id"]
          },
        ]
      }
      drivers: {
        Row: {
          active: boolean
          active_from: string
          active_until: string | null
          display_name: string
          employee_code: string
          id: string
          site_id: string
          version: number
        }
        Insert: {
          active?: boolean
          active_from?: string
          active_until?: string | null
          display_name: string
          employee_code: string
          id?: string
          site_id: string
          version?: number
        }
        Update: {
          active?: boolean
          active_from?: string
          active_until?: string | null
          display_name?: string
          employee_code?: string
          id?: string
          site_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "drivers_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_corrections: {
        Row: {
          actor_id: string
          correction: Json
          created_at: string
          id: string
          inspection_id: string
          reason: string
        }
        Insert: {
          actor_id: string
          correction: Json
          created_at?: string
          id?: string
          inspection_id: string
          reason: string
        }
        Update: {
          actor_id?: string
          correction?: Json
          created_at?: string
          id?: string
          inspection_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspection_corrections_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_corrections_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_photos: {
        Row: {
          bytes: number | null
          created_at: string
          drive_file_id: string | null
          id: string
          inspection_id: string
          item_id: string | null
          mime_type: string | null
          sha256: string | null
          status: Database["public"]["Enums"]["evidence_state"]
          template_id: string
          upload_lease: string | null
          upload_until: string | null
        }
        Insert: {
          bytes?: number | null
          created_at?: string
          drive_file_id?: string | null
          id?: string
          inspection_id: string
          item_id?: string | null
          mime_type?: string | null
          sha256?: string | null
          status?: Database["public"]["Enums"]["evidence_state"]
          template_id: string
          upload_lease?: string | null
          upload_until?: string | null
        }
        Update: {
          bytes?: number | null
          created_at?: string
          drive_file_id?: string | null
          id?: string
          inspection_id?: string
          item_id?: string | null
          mime_type?: string | null
          sha256?: string | null
          status?: Database["public"]["Enums"]["evidence_state"]
          template_id?: string
          upload_lease?: string | null
          upload_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inspection_photos_inspection_id_template_id_fkey"
            columns: ["inspection_id", "template_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id", "template_id"]
          },
          {
            foreignKeyName: "inspection_photos_template_id_item_id_fkey"
            columns: ["template_id", "item_id"]
            isOneToOne: false
            referencedRelation: "checklist_items"
            referencedColumns: ["template_id", "id"]
          },
        ]
      }
      inspection_responses: {
        Row: {
          answer: Database["public"]["Enums"]["answer_value"]
          inspection_id: string
          item_id: string
          remarks: string | null
          template_id: string
        }
        Insert: {
          answer: Database["public"]["Enums"]["answer_value"]
          inspection_id: string
          item_id: string
          remarks?: string | null
          template_id: string
        }
        Update: {
          answer?: Database["public"]["Enums"]["answer_value"]
          inspection_id?: string
          item_id?: string
          remarks?: string | null
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspection_responses_inspection_id_template_id_fkey"
            columns: ["inspection_id", "template_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id", "template_id"]
          },
          {
            foreignKeyName: "inspection_responses_template_id_item_id_fkey"
            columns: ["template_id", "item_id"]
            isOneToOne: false
            referencedRelation: "checklist_items"
            referencedColumns: ["template_id", "id"]
          },
        ]
      }
      inspections: {
        Row: {
          additional_remarks: string | null
          attested: boolean
          created_at: string
          draft_version: number
          driver_id: string | null
          driver_name_snapshot: string | null
          fuel_level: number | null
          id: string
          inspection_date: string
          meter_hours: number | null
          mileage_km: number | null
          reference: string | null
          shift: string
          site_id: string
          site_name_snapshot: string
          slot: string
          state: Database["public"]["Enums"]["inspection_state"]
          submitted_at: string | null
          supervisor_id: string
          supervisor_name_snapshot: string
          technician_name: string | null
          template_id: string
          updated_at: string
          vehicle_fleet_code_snapshot: string | null
          vehicle_id: string
          vehicle_registration_snapshot: string
        }
        Insert: {
          additional_remarks?: string | null
          attested?: boolean
          created_at?: string
          draft_version?: number
          driver_id?: string | null
          driver_name_snapshot?: string | null
          fuel_level?: number | null
          id?: string
          inspection_date: string
          meter_hours?: number | null
          mileage_km?: number | null
          reference?: string | null
          shift?: string
          site_id: string
          site_name_snapshot: string
          slot?: string
          state?: Database["public"]["Enums"]["inspection_state"]
          submitted_at?: string | null
          supervisor_id: string
          supervisor_name_snapshot: string
          technician_name?: string | null
          template_id: string
          updated_at?: string
          vehicle_fleet_code_snapshot?: string | null
          vehicle_id: string
          vehicle_registration_snapshot: string
        }
        Update: {
          additional_remarks?: string | null
          attested?: boolean
          created_at?: string
          draft_version?: number
          driver_id?: string | null
          driver_name_snapshot?: string | null
          fuel_level?: number | null
          id?: string
          inspection_date?: string
          meter_hours?: number | null
          mileage_km?: number | null
          reference?: string | null
          shift?: string
          site_id?: string
          site_name_snapshot?: string
          slot?: string
          state?: Database["public"]["Enums"]["inspection_state"]
          submitted_at?: string | null
          supervisor_id?: string
          supervisor_name_snapshot?: string
          technician_name?: string | null
          template_id?: string
          updated_at?: string
          vehicle_fleet_code_snapshot?: string | null
          vehicle_id?: string
          vehicle_registration_snapshot?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspections_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_supervisor_id_fkey"
            columns: ["supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "checklist_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active: boolean
          created_at: string
          credential_lock: string | null
          display_name: string
          employee_code: string | null
          id: string
          must_change_password: boolean
          role: Database["public"]["Enums"]["app_role"]
          valid_after: string
          version: number
        }
        Insert: {
          active?: boolean
          created_at?: string
          credential_lock?: string | null
          display_name: string
          employee_code?: string | null
          id: string
          must_change_password?: boolean
          role: Database["public"]["Enums"]["app_role"]
          valid_after?: string
          version?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          credential_lock?: string | null
          display_name?: string
          employee_code?: string | null
          id?: string
          must_change_password?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          valid_after?: string
          version?: number
        }
        Relationships: []
      }
      schedule_days: {
        Row: {
          captured_at: string
          captured_by: string
          day_type: string
          note: string | null
          schedule_date: string
          site_id: string
          version: number
        }
        Insert: {
          captured_at?: string
          captured_by: string
          day_type: string
          note?: string | null
          schedule_date: string
          site_id: string
          version?: number
        }
        Update: {
          captured_at?: string
          captured_by?: string
          day_type?: string
          note?: string | null
          schedule_date?: string
          site_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "schedule_days_captured_by_fkey"
            columns: ["captured_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_days_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      site_memberships: {
        Row: {
          profile_id: string
          site_id: string
        }
        Insert: {
          profile_id: string
          site_id: string
        }
        Update: {
          profile_id?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_memberships_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_memberships_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      sites: {
        Row: {
          active: boolean
          active_from: string
          active_until: string | null
          id: string
          name: string
          version: number
        }
        Insert: {
          active?: boolean
          active_from?: string
          active_until?: string | null
          id?: string
          name: string
          version?: number
        }
        Update: {
          active?: boolean
          active_from?: string
          active_until?: string | null
          id?: string
          name?: string
          version?: number
        }
        Relationships: []
      }
      sync_jobs: {
        Row: {
          attempts: number
          checked_at: string | null
          completed_at: string | null
          created_at: string
          event_key: string
          id: string
          inspection_id: string
          last_error: string | null
          lease_token: string | null
          locked_until: string | null
          next_attempt_at: string
          reconciling: boolean
          state: Database["public"]["Enums"]["job_state"]
          workbook_period: string | null
          worker_id: string | null
        }
        Insert: {
          attempts?: number
          checked_at?: string | null
          completed_at?: string | null
          created_at?: string
          event_key: string
          id?: string
          inspection_id: string
          last_error?: string | null
          lease_token?: string | null
          locked_until?: string | null
          next_attempt_at?: string
          reconciling?: boolean
          state?: Database["public"]["Enums"]["job_state"]
          workbook_period?: string | null
          worker_id?: string | null
        }
        Update: {
          attempts?: number
          checked_at?: string | null
          completed_at?: string | null
          created_at?: string
          event_key?: string
          id?: string
          inspection_id?: string
          last_error?: string | null
          lease_token?: string | null
          locked_until?: string | null
          next_attempt_at?: string
          reconciling?: boolean
          state?: Database["public"]["Enums"]["job_state"]
          workbook_period?: string | null
          worker_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sync_jobs_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicles: {
        Row: {
          active: boolean
          active_from: string
          active_until: string | null
          asset_type: Database["public"]["Enums"]["asset_type"]
          category: string
          created_at: string
          fleet_code: string | null
          id: string
          identifier_status: string
          registration: string | null
          serial_no: string | null
          site_id: string
          version: number
          year_of_manufacture: number | null
        }
        Insert: {
          active?: boolean
          active_from?: string
          active_until?: string | null
          asset_type?: Database["public"]["Enums"]["asset_type"]
          category: string
          created_at?: string
          fleet_code?: string | null
          id?: string
          identifier_status?: string
          registration?: string | null
          serial_no?: string | null
          site_id: string
          version?: number
          year_of_manufacture?: number | null
        }
        Update: {
          active?: boolean
          active_from?: string
          active_until?: string | null
          asset_type?: Database["public"]["Enums"]["asset_type"]
          category?: string
          created_at?: string
          fleet_code?: string | null
          id?: string
          identifier_status?: string
          registration?: string | null
          serial_no?: string | null
          site_id?: string
          version?: number
          year_of_manufacture?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "vehicles_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      account_remediation: {
        Args: { p_actor: string; p_reason: string; p_target: string }
        Returns: undefined
      }
      admin_change_scope: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      allocate_sheet_row: {
        Args: { p_key: string; p_period: string; p_tab: string }
        Returns: number
      }
      append_correction: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      audit_feed: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      begin_provision: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      capture_schedule_day: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      claim_sync_jobs: {
        Args: {
          p_limit: number
          p_mode: string
          p_reconcile: boolean
          p_worker: string
        }
        Returns: Json
      }
      create_draft: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      drive_folder: {
        Args: { p_name: string; p_parent: string; p_proposed: string }
        Returns: Json
      }
      evidence_read: {
        Args: {
          p_actor: string
          p_inspection: string
          p_photo: string
          p_session: string
        }
        Returns: Json
      }
      executive_overview: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      finalize_inspection: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      fleet_mutate: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      integration_health_read: {
        Args: { p_actor: string; p_session: string }
        Returns: Json
      }
      mock_file: { Args: { p_id: string; p_payload: string }; Returns: Json }
      mock_sheet: {
        Args: { p_book: string; p_rows: Json; p_write: boolean }
        Returns: Json
      }
      password_begin: {
        Args: { p_actor: string; p_session: string }
        Returns: Json
      }
      password_finish: {
        Args: {
          p_actor: string
          p_session: string
          p_target: string
          p_version: number
        }
        Returns: Json
      }
      photo_mutate: {
        Args: {
          p_action: string
          p_actor: string
          p_body: Json
          p_session: string
        }
        Returns: Json
      }
      publish_template: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      report_export: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      requeue_sync_job: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      resolve_employee_login: {
        Args: { p_client_hash: string; p_employee_code: string }
        Returns: Json
      }
      review_defect: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      save_draft: {
        Args: { p_actor: string; p_body: Json; p_session: string }
        Returns: Json
      }
      settle_sync_job: {
        Args: {
          p_delay: number
          p_error: string
          p_job: string
          p_repaired: boolean
          p_state: Database["public"]["Enums"]["job_state"]
          p_token: string
        }
        Returns: Json
      }
      staff_context: {
        Args: { p_actor: string; p_operation: string; p_session: string }
        Returns: Json
      }
      sync_packet: { Args: { p_job: string; p_token: string }; Returns: Json }
    }
    Enums: {
      answer_value: "ok" | "defect" | "na"
      app_role: "supervisor" | "junior" | "senior" | "admin"
      asset_type:
        | "tipper"
        | "prime_mover"
        | "trailer"
        | "truck"
        | "forklift"
        | "loader"
        | "other"
      defect_state: "open" | "under_review" | "resolved" | "closed"
      evidence_state: "reserved" | "ready" | "failed" | "removed"
      inspection_state: "draft" | "submitted"
      job_state: "pending" | "processing" | "retry" | "done" | "dead"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      answer_value: ["ok", "defect", "na"],
      app_role: ["supervisor", "junior", "senior", "admin"],
      asset_type: [
        "tipper",
        "prime_mover",
        "trailer",
        "truck",
        "forklift",
        "loader",
        "other",
      ],
      defect_state: ["open", "under_review", "resolved", "closed"],
      evidence_state: ["reserved", "ready", "failed", "removed"],
      inspection_state: ["draft", "submitted"],
      job_state: ["pending", "processing", "retry", "done", "dead"],
    },
  },
} as const

