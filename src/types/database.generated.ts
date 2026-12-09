export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      ai_usage: {
        Row: {
          action: string
          created_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          id?: never
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      billing: {
        Row: {
          billing_interval: string | null
          cancel_at_period_end: boolean
          current_period_end: string | null
          exempt: boolean
          plan: string | null
          status: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          trial_ends_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          billing_interval?: string | null
          cancel_at_period_end?: boolean
          current_period_end?: string | null
          exempt?: boolean
          plan?: string | null
          status?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_ends_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          billing_interval?: string | null
          cancel_at_period_end?: boolean
          current_period_end?: string | null
          exempt?: boolean
          plan?: string | null
          status?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_ends_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      companies: {
        Row: {
          city: string | null
          collected_at: string
          country: string
          created_at: string
          detected_stack: string[]
          discovered_by: string | null
          engaged_at: string | null
          estimated_amount: number | null
          events_checked_at: string | null
          finances_year: number | null
          founded_on: string | null
          headcount_code: string | null
          icp_profile_id: string | null
          id: string
          kind: string
          last_interaction_at: string | null
          legal_form: string | null
          naf_code: string | null
          name: string
          net_income: number | null
          next_action: string | null
          notes: string | null
          origin: string
          pipeline_run_id: string | null
          postal_code: string | null
          registration_id: string | null
          revenue: number | null
          score: number | null
          scored_at: string | null
          sector: string | null
          segment: string | null
          segment_set_by: string
          size_category: string | null
          source_id: string | null
          source_url: string | null
          stack_detected_at: string | null
          stage_id: string | null
          strategy_id: string | null
          updated_at: string
          user_id: string
          website: string | null
          website_audit_url: string | null
          website_audited_at: string | null
          website_domain: string | null
          website_observations: Json | null
          website_observed_at: string | null
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          collected_at?: string
          country?: string
          created_at?: string
          detected_stack?: string[]
          discovered_by?: string | null
          engaged_at?: string | null
          estimated_amount?: number | null
          events_checked_at?: string | null
          finances_year?: number | null
          founded_on?: string | null
          headcount_code?: string | null
          icp_profile_id?: string | null
          id?: string
          kind?: string
          last_interaction_at?: string | null
          legal_form?: string | null
          naf_code?: string | null
          name: string
          net_income?: number | null
          next_action?: string | null
          notes?: string | null
          origin?: string
          pipeline_run_id?: string | null
          postal_code?: string | null
          registration_id?: string | null
          revenue?: number | null
          score?: number | null
          scored_at?: string | null
          sector?: string | null
          segment?: string | null
          segment_set_by?: string
          size_category?: string | null
          source_id?: string | null
          source_url?: string | null
          stack_detected_at?: string | null
          stage_id?: string | null
          strategy_id?: string | null
          updated_at?: string
          user_id: string
          website?: string | null
          website_audit_url?: string | null
          website_audited_at?: string | null
          website_domain?: never
          website_observations?: Json | null
          website_observed_at?: string | null
        }
        Update: {
          city?: string | null
          collected_at?: string
          country?: string
          created_at?: string
          detected_stack?: string[]
          discovered_by?: string | null
          engaged_at?: string | null
          estimated_amount?: number | null
          events_checked_at?: string | null
          finances_year?: number | null
          founded_on?: string | null
          headcount_code?: string | null
          icp_profile_id?: string | null
          id?: string
          kind?: string
          last_interaction_at?: string | null
          legal_form?: string | null
          naf_code?: string | null
          name?: string
          net_income?: number | null
          next_action?: string | null
          notes?: string | null
          origin?: string
          pipeline_run_id?: string | null
          postal_code?: string | null
          registration_id?: string | null
          revenue?: number | null
          score?: number | null
          scored_at?: string | null
          sector?: string | null
          segment?: string | null
          segment_set_by?: string
          size_category?: string | null
          source_id?: string | null
          source_url?: string | null
          stack_detected_at?: string | null
          stage_id?: string | null
          strategy_id?: string | null
          updated_at?: string
          user_id?: string
          website?: string | null
          website_audit_url?: string | null
          website_audited_at?: string | null
          website_domain?: never
          website_observations?: Json | null
          website_observed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "companies_icp_profile_id_user_id_fkey"
            columns: ["icp_profile_id", "user_id"]
            isOneToOne: false
            referencedRelation: "icp_profiles"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "companies_pipeline_run_id_fkey"
            columns: ["pipeline_run_id"]
            isOneToOne: false
            referencedRelation: "pipeline_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "companies_source_id_user_id_fkey"
            columns: ["source_id", "user_id"]
            isOneToOne: false
            referencedRelation: "lead_sources"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "companies_stage_id_user_id_fkey"
            columns: ["stage_id", "user_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "companies_strategy_id_user_id_fkey"
            columns: ["strategy_id", "user_id"]
            isOneToOne: false
            referencedRelation: "prospect_strategies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      company_contacts: {
        Row: {
          collected_at: string
          company_id: string
          created_at: string
          data_source: string
          email: string | null
          email_confidence: number | null
          email_source: string | null
          first_name: string | null
          id: string
          is_decision_maker: boolean
          last_name: string | null
          linkedin_url: string | null
          notes: string | null
          opted_out_at: string | null
          phone: string | null
          role: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          collected_at?: string
          company_id: string
          created_at?: string
          data_source?: string
          email?: string | null
          email_confidence?: number | null
          email_source?: string | null
          first_name?: string | null
          id?: string
          is_decision_maker?: boolean
          last_name?: string | null
          linkedin_url?: string | null
          notes?: string | null
          opted_out_at?: string | null
          phone?: string | null
          role?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          collected_at?: string
          company_id?: string
          created_at?: string
          data_source?: string
          email?: string | null
          email_confidence?: number | null
          email_source?: string | null
          first_name?: string | null
          id?: string
          is_decision_maker?: boolean
          last_name?: string | null
          linkedin_url?: string | null
          notes?: string | null
          opted_out_at?: string | null
          phone?: string | null
          role?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_contacts_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      company_deep_analyses: {
        Row: {
          company_id: string
          error: string | null
          finished_at: string | null
          id: string
          provider: string | null
          result: Json | null
          signals_added: number
          started_at: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          error?: string | null
          finished_at?: string | null
          id?: string
          provider?: string | null
          result?: Json | null
          signals_added?: number
          started_at?: string
          status?: string
          user_id: string
        }
        Update: {
          company_id?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          provider?: string | null
          result?: Json | null
          signals_added?: number
          started_at?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_deep_analyses_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      company_interactions: {
        Row: {
          company_id: string
          contact_id: string | null
          content: string | null
          created_at: string
          created_via: string
          direction: string | null
          duration_seconds: number | null
          id: string
          occurred_at: string
          status: string
          subject: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          contact_id?: string | null
          content?: string | null
          created_at?: string
          created_via?: string
          direction?: string | null
          duration_seconds?: number | null
          id?: string
          occurred_at?: string
          status?: string
          subject?: string | null
          type: string
          user_id: string
        }
        Update: {
          company_id?: string
          contact_id?: string | null
          content?: string | null
          created_at?: string
          created_via?: string
          direction?: string | null
          duration_seconds?: number | null
          id?: string
          occurred_at?: string
          status?: string
          subject?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_interactions_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "company_interactions_contact_id_company_id_fkey"
            columns: ["contact_id", "company_id"]
            isOneToOne: false
            referencedRelation: "company_contacts"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "company_interactions_contact_id_company_id_fkey"
            columns: ["contact_id", "company_id"]
            isOneToOne: false
            referencedRelation: "contact_outreach"
            referencedColumns: ["contact_id", "company_id"]
          },
        ]
      }
      company_qualifications: {
        Row: {
          company_id: string
          created_at: string
          elimination_reason: string | null
          icp_profile_id: string
          icp_version: number
          id: string
          is_eliminated: boolean
          model: string | null
          reasons: NonNullable<Json>
          score: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          elimination_reason?: string | null
          icp_profile_id: string
          icp_version: number
          id?: string
          is_eliminated?: boolean
          model?: string | null
          reasons?: NonNullable<Json>
          score: number
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          elimination_reason?: string | null
          icp_profile_id?: string
          icp_version?: number
          id?: string
          is_eliminated?: boolean
          model?: string | null
          reasons?: NonNullable<Json>
          score?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_qualifications_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "company_qualifications_icp_profile_id_user_id_fkey"
            columns: ["icp_profile_id", "user_id"]
            isOneToOne: false
            referencedRelation: "icp_profiles"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      company_signals: {
        Row: {
          company_id: string
          created_at: string
          dedupe_key: string | null
          detected_at: string
          event_at: string | null
          evidence: NonNullable<Json>
          expires_at: string | null
          id: string
          invalidated_at: string | null
          signal_type: string
          source: string
          source_url: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          dedupe_key?: string | null
          detected_at?: string
          event_at?: string | null
          evidence?: NonNullable<Json>
          expires_at?: string | null
          id?: string
          invalidated_at?: string | null
          signal_type: string
          source?: string
          source_url?: string | null
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          dedupe_key?: string | null
          detected_at?: string
          event_at?: string | null
          evidence?: NonNullable<Json>
          expires_at?: string | null
          id?: string
          invalidated_at?: string | null
          signal_type?: string
          source?: string
          source_url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_signals_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "company_signals_signal_type_fkey"
            columns: ["signal_type"]
            isOneToOne: false
            referencedRelation: "signal_types"
            referencedColumns: ["key"]
          },
        ]
      }
      company_stage_events: {
        Row: {
          changed_at: string
          changed_by: string
          company_id: string
          from_stage_id: string | null
          from_stage_kind: string | null
          from_stage_name: string | null
          id: string
          interaction_id: string | null
          to_stage_id: string | null
          to_stage_kind: string | null
          to_stage_name: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          company_id: string
          from_stage_id?: string | null
          from_stage_kind?: string | null
          from_stage_name?: string | null
          id?: string
          interaction_id?: string | null
          to_stage_id?: string | null
          to_stage_kind?: string | null
          to_stage_name?: string | null
          user_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          company_id?: string
          from_stage_id?: string | null
          from_stage_kind?: string | null
          from_stage_name?: string | null
          id?: string
          interaction_id?: string | null
          to_stage_id?: string | null
          to_stage_kind?: string | null
          to_stage_name?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_stage_events_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      connector_settings: {
        Row: {
          disabled_reason: string | null
          enabled: boolean
          key: string
          label: string
          provider: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          disabled_reason?: string | null
          enabled?: boolean
          key: string
          label: string
          provider: string
          updated_at?: string
        }
        Update: {
          disabled_reason?: string | null
          enabled?: boolean
          key?: string
          label?: string
          provider?: string
          updated_at?: string
        }
        Relationships: []
      }
      data_access_log: {
        Row: {
          action: string
          created_at: string
          details: NonNullable<Json>
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      data_retention_settings: {
        Row: {
          auto_purge_enabled: boolean
          inactive_prospect_months: number
          last_purge_at: string | null
          linkedin_posts_days: number
          sophie_chat_months: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_purge_enabled?: boolean
          inactive_prospect_months?: number
          last_purge_at?: string | null
          linkedin_posts_days?: number
          sophie_chat_months?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_purge_enabled?: boolean
          inactive_prospect_months?: number
          last_purge_at?: string | null
          linkedin_posts_days?: number
          sophie_chat_months?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      feedback: {
        Row: {
          created_at: string
          id: string
          kind: string
          message: string
          page: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          message: string
          page?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          message?: string
          page?: string | null
          user_id?: string
        }
        Relationships: []
      }
      icp_profiles: {
        Row: {
          created_at: string
          criteria: NonNullable<Json>
          id: string
          is_active: boolean
          name: string
          profession_key: string | null
          signal_recommendations: Json | null
          signal_weights: NonNullable<Json>
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          criteria?: NonNullable<Json>
          id?: string
          is_active?: boolean
          name: string
          profession_key?: string | null
          signal_recommendations?: Json | null
          signal_weights?: NonNullable<Json>
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          created_at?: string
          criteria?: NonNullable<Json>
          id?: string
          is_active?: boolean
          name?: string
          profession_key?: string | null
          signal_recommendations?: Json | null
          signal_weights?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "icp_profiles_profession_key_fkey"
            columns: ["profession_key"]
            isOneToOne: false
            referencedRelation: "professions"
            referencedColumns: ["key"]
          },
        ]
      }
      lead_sources: {
        Row: {
          created_at: string
          icon: string | null
          id: string
          name: string
          order: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string | null
          id?: string
          name: string
          order: number
          user_id: string
        }
        Update: {
          created_at?: string
          icon?: string | null
          id?: string
          name?: string
          order?: number
          user_id?: string
        }
        Relationships: []
      }
      linkedin_automation: {
        Row: {
          daily_invitations_limit: number
          daily_messages_limit: number
          enabled: boolean
          invitations_held_until: string | null
          last_action_at: string | null
          last_seen_at: string | null
          low_acceptance_since: string | null
          paused_at: string | null
          paused_reason: string | null
          paused_until: string | null
          post_keywords: string[]
          post_search_at: string | null
          post_search_enabled: boolean
          post_search_error: string | null
          ramp_up_until: string | null
          risk_accepted_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          daily_invitations_limit?: number
          daily_messages_limit?: number
          enabled?: boolean
          invitations_held_until?: string | null
          last_action_at?: string | null
          last_seen_at?: string | null
          low_acceptance_since?: string | null
          paused_at?: string | null
          paused_reason?: string | null
          paused_until?: string | null
          post_keywords?: string[]
          post_search_at?: string | null
          post_search_enabled?: boolean
          post_search_error?: string | null
          ramp_up_until?: string | null
          risk_accepted_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          daily_invitations_limit?: number
          daily_messages_limit?: number
          enabled?: boolean
          invitations_held_until?: string | null
          last_action_at?: string | null
          last_seen_at?: string | null
          low_acceptance_since?: string | null
          paused_at?: string | null
          paused_reason?: string | null
          paused_until?: string | null
          post_keywords?: string[]
          post_search_at?: string | null
          post_search_enabled?: boolean
          post_search_error?: string | null
          ramp_up_until?: string | null
          risk_accepted_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      linkedin_posts: {
        Row: {
          author_headline: string | null
          author_linkedin_url: string | null
          author_name: string
          company_id: string | null
          company_name: string | null
          contact_id: string | null
          created_at: string
          email: string | null
          filter_reason: string | null
          id: string
          keyword: string | null
          post_url: string
          post_urn: string
          posted_at: string | null
          status: string
          summary: string | null
          text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author_headline?: string | null
          author_linkedin_url?: string | null
          author_name: string
          company_id?: string | null
          company_name?: string | null
          contact_id?: string | null
          created_at?: string
          email?: string | null
          filter_reason?: string | null
          id?: string
          keyword?: string | null
          post_url: string
          post_urn: string
          posted_at?: string | null
          status?: string
          summary?: string | null
          text: string
          updated_at?: string
          user_id: string
        }
        Update: {
          author_headline?: string | null
          author_linkedin_url?: string | null
          author_name?: string
          company_id?: string | null
          company_name?: string | null
          contact_id?: string | null
          created_at?: string
          email?: string | null
          filter_reason?: string | null
          id?: string
          keyword?: string | null
          post_url?: string
          post_urn?: string
          posted_at?: string | null
          status?: string
          summary?: string | null
          text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "linkedin_posts_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "linkedin_posts_contact_id_user_id_fkey"
            columns: ["contact_id", "user_id"]
            isOneToOne: false
            referencedRelation: "company_contacts"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "linkedin_posts_contact_id_user_id_fkey"
            columns: ["contact_id", "user_id"]
            isOneToOne: false
            referencedRelation: "contact_outreach"
            referencedColumns: ["contact_id", "user_id"]
          },
        ]
      }
      linkedin_sequences: {
        Row: {
          automation_error: string | null
          automation_error_at: string | null
          connected_at: string | null
          contact_id: string
          created_at: string
          follow_up_1: string | null
          follow_up_1_at: string | null
          follow_up_2: string | null
          follow_up_2_at: string | null
          id: string
          invited_at: string | null
          last_checked_at: string | null
          list_id: string | null
          message: string | null
          message_angle: string | null
          messaged_at: string | null
          profile_urn: string | null
          replied_at: string | null
          status: string
          stopped_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          automation_error?: string | null
          automation_error_at?: string | null
          connected_at?: string | null
          contact_id: string
          created_at?: string
          follow_up_1?: string | null
          follow_up_1_at?: string | null
          follow_up_2?: string | null
          follow_up_2_at?: string | null
          id?: string
          invited_at?: string | null
          last_checked_at?: string | null
          list_id?: string | null
          message?: string | null
          message_angle?: string | null
          messaged_at?: string | null
          profile_urn?: string | null
          replied_at?: string | null
          status?: string
          stopped_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          automation_error?: string | null
          automation_error_at?: string | null
          connected_at?: string | null
          contact_id?: string
          created_at?: string
          follow_up_1?: string | null
          follow_up_1_at?: string | null
          follow_up_2?: string | null
          follow_up_2_at?: string | null
          id?: string
          invited_at?: string | null
          last_checked_at?: string | null
          list_id?: string | null
          message?: string | null
          message_angle?: string | null
          messaged_at?: string | null
          profile_urn?: string | null
          replied_at?: string | null
          status?: string
          stopped_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "linkedin_sequences_contact_id_user_id_fkey"
            columns: ["contact_id", "user_id"]
            isOneToOne: false
            referencedRelation: "company_contacts"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "linkedin_sequences_contact_id_user_id_fkey"
            columns: ["contact_id", "user_id"]
            isOneToOne: false
            referencedRelation: "contact_outreach"
            referencedColumns: ["contact_id", "user_id"]
          },
          {
            foreignKeyName: "linkedin_sequences_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "prospect_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_tool_calls: {
        Row: {
          client_id: string | null
          created_at: string
          duration_ms: number
          error_code: string | null
          id: number
          ok: boolean
          tool: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client_id?: string | null
          created_at?: string
          duration_ms: number
          error_code?: string | null
          id?: never
          ok: boolean
          tool: string
          user_id?: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          duration_ms?: number
          error_code?: string | null
          id?: never
          ok?: boolean
          tool?: string
          user_id?: string
        }
        Relationships: []
      }
      message_style_examples: {
        Row: {
          channel: string
          content: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          content: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          channel?: string
          content?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      opt_out_links: {
        Row: {
          contact_id: string
          created_at: string
          token_hash: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          token_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          token_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "opt_out_links_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "company_contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opt_out_links_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_outreach"
            referencedColumns: ["contact_id"]
          },
        ]
      }
      pipeline_runs: {
        Row: {
          companies_created: number
          companies_seen: number
          companies_skipped: number
          details: NonNullable<Json>
          error: string | null
          finished_at: string | null
          id: string
          started_at: string
          status: string
          triggered_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          companies_created?: number
          companies_seen?: number
          companies_skipped?: number
          details?: NonNullable<Json>
          error?: string | null
          finished_at?: string | null
          id?: string
          started_at?: string
          status?: string
          triggered_by: string
          user_id: string
        }
        Update: {
          companies_created?: number
          companies_seen?: number
          companies_skipped?: number
          details?: NonNullable<Json>
          error?: string | null
          finished_at?: string | null
          id?: string
          started_at?: string
          status?: string
          triggered_by?: string
          user_id?: string
        }
        Relationships: []
      }
      pipeline_stages: {
        Row: {
          color: string
          created_at: string
          id: string
          is_default: boolean
          kind: string
          name: string
          order: number
          role: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color: string
          created_at?: string
          id?: string
          is_default?: boolean
          kind?: string
          name: string
          order: number
          role?: string | null
          user_id: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          is_default?: boolean
          kind?: string
          name?: string
          order?: number
          role?: string | null
          user_id?: string
        }
        Relationships: []
      }
      portfolio_references: {
        Row: {
          client_name: string | null
          created_at: string
          id: string
          is_client_name_public: boolean
          naf_code: string | null
          sector: string | null
          summary: string
          technologies: string[]
          title: string
          updated_at: string
          url: string | null
          user_id: string
          year: number | null
        }
        ComputedFields: never
        Insert: {
          client_name?: string | null
          created_at?: string
          id?: string
          is_client_name_public?: boolean
          naf_code?: string | null
          sector?: string | null
          summary: string
          technologies?: string[]
          title: string
          updated_at?: string
          url?: string | null
          user_id: string
          year?: number | null
        }
        Update: {
          client_name?: string | null
          created_at?: string
          id?: string
          is_client_name_public?: boolean
          naf_code?: string | null
          sector?: string | null
          summary?: string
          technologies?: string[]
          title?: string
          updated_at?: string
          url?: string | null
          user_id?: string
          year?: number | null
        }
        Relationships: []
      }
      profession_signals: {
        Row: {
          default_weight: number
          profession_key: string
          signal_type: string
        }
        ComputedFields: never
        Insert: {
          default_weight?: number
          profession_key: string
          signal_type: string
        }
        Update: {
          default_weight?: number
          profession_key?: string
          signal_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "profession_signals_profession_key_fkey"
            columns: ["profession_key"]
            isOneToOne: false
            referencedRelation: "professions"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "profession_signals_signal_type_fkey"
            columns: ["signal_type"]
            isOneToOne: false
            referencedRelation: "signal_types"
            referencedColumns: ["key"]
          },
        ]
      }
      professions: {
        Row: {
          created_at: string
          default_icp: NonNullable<Json>
          description: string | null
          is_active: boolean
          key: string
          label: string
          order: number
          suggested_keywords: string[]
          target_roles: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_icp?: NonNullable<Json>
          description?: string | null
          is_active?: boolean
          key: string
          label: string
          order?: number
          suggested_keywords?: string[]
          target_roles?: string[]
        }
        Update: {
          created_at?: string
          default_icp?: NonNullable<Json>
          description?: string | null
          is_active?: boolean
          key?: string
          label?: string
          order?: number
          suggested_keywords?: string[]
          target_roles?: string[]
        }
        Relationships: []
      }
      prospect_list_members: {
        Row: {
          added_at: string
          contact_id: string
          list_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          contact_id: string
          list_id: string
          user_id: string
        }
        Update: {
          added_at?: string
          contact_id?: string
          list_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_list_members_contact_id_user_id_fkey"
            columns: ["contact_id", "user_id"]
            isOneToOne: false
            referencedRelation: "company_contacts"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "prospect_list_members_contact_id_user_id_fkey"
            columns: ["contact_id", "user_id"]
            isOneToOne: false
            referencedRelation: "contact_outreach"
            referencedColumns: ["contact_id", "user_id"]
          },
          {
            foreignKeyName: "prospect_list_members_list_id_user_id_fkey"
            columns: ["list_id", "user_id"]
            isOneToOne: false
            referencedRelation: "prospect_lists"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      prospect_lists: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      prospect_strategies: {
        Row: {
          approach: string
          created_at: string
          cursor: NonNullable<Json>
          filters: NonNullable<Json>
          id: string
          is_active: boolean
          last_run_at: string | null
          name: string
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approach: string
          created_at?: string
          cursor?: NonNullable<Json>
          filters?: NonNullable<Json>
          id?: string
          is_active?: boolean
          last_run_at?: string | null
          name: string
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          approach?: string
          created_at?: string
          cursor?: NonNullable<Json>
          filters?: NonNullable<Json>
          id?: string
          is_active?: boolean
          last_run_at?: string | null
          name?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      prospection_settings: {
        Row: {
          accepted_intermediaries: string[]
          bodacc_cursor: string | null
          bodacc_takeovers_cursor: string | null
          created_at: string
          days_of_week: number[]
          departments: string[]
          excluded_naf_sections: string[]
          is_active: boolean
          job_postings_cursor: string | null
          max_companies_per_run: number
          next_run_at: string | null
          run_hour: number
          sources: string[]
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_intermediaries?: string[]
          bodacc_cursor?: string | null
          bodacc_takeovers_cursor?: string | null
          created_at?: string
          days_of_week?: number[]
          departments?: string[]
          excluded_naf_sections?: string[]
          is_active?: boolean
          job_postings_cursor?: string | null
          max_companies_per_run?: number
          next_run_at?: string | null
          run_hour?: number
          sources?: string[]
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          accepted_intermediaries?: string[]
          bodacc_cursor?: string | null
          bodacc_takeovers_cursor?: string | null
          created_at?: string
          days_of_week?: number[]
          departments?: string[]
          excluded_naf_sections?: string[]
          is_active?: boolean
          job_postings_cursor?: string | null
          max_companies_per_run?: number
          next_run_at?: string | null
          run_hour?: number
          sources?: string[]
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          bucket: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hits?: number
          window_start: string
        }
        Update: {
          bucket?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      reminders: {
        Row: {
          company_id: string | null
          completed_at: string | null
          created_at: string | null
          created_via: string
          due_at: string
          id: string
          priority: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          created_via?: string
          due_at: string
          id?: string
          priority?: string | null
          title: string
          user_id: string
        }
        Update: {
          company_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          created_via?: string
          due_at?: string
          id?: string
          priority?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reminders_company_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      signal_types: {
        Row: {
          availability: string
          category: string
          created_at: string
          default_ttl_days: number | null
          description: string | null
          is_active: boolean
          key: string
          label: string
          nature: string
          reliability: string
          retention_days: number
        }
        ComputedFields: never
        Insert: {
          availability?: string
          category?: string
          created_at?: string
          default_ttl_days?: number | null
          description?: string | null
          is_active?: boolean
          key: string
          label: string
          nature?: string
          reliability?: string
          retention_days?: number
        }
        Update: {
          availability?: string
          category?: string
          created_at?: string
          default_ttl_days?: number | null
          description?: string | null
          is_active?: boolean
          key?: string
          label?: string
          nature?: string
          reliability?: string
          retention_days?: number
        }
        Relationships: []
      }
      sophie_actions: {
        Row: {
          args: NonNullable<Json>
          company_id: string | null
          conversation_id: string | null
          created_at: string
          decided_at: string | null
          error: string | null
          executed_at: string | null
          id: string
          kind: string
          result: Json | null
          status: string
          summary: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          args?: NonNullable<Json>
          company_id?: string | null
          conversation_id?: string | null
          created_at?: string
          decided_at?: string | null
          error?: string | null
          executed_at?: string | null
          id?: string
          kind: string
          result?: Json | null
          status?: string
          summary: string
          user_id: string
        }
        Update: {
          args?: NonNullable<Json>
          company_id?: string | null
          conversation_id?: string | null
          created_at?: string
          decided_at?: string | null
          error?: string | null
          executed_at?: string | null
          id?: string
          kind?: string
          result?: Json | null
          status?: string
          summary?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sophie_actions_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "sophie_actions_conversation_id_user_id_fkey"
            columns: ["conversation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sophie_conversations"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      sophie_conversations: {
        Row: {
          created_at: string
          id: string
          summary: string | null
          summary_until: string | null
          title: string
          title_set_by: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          summary?: string | null
          summary_until?: string | null
          title?: string
          title_set_by?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          summary?: string | null
          summary_until?: string | null
          title?: string
          title_set_by?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sophie_drafts: {
        Row: {
          body: string
          channel: string
          created_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          channel: string
          created_at?: string
          id?: never
          user_id: string
        }
        Update: {
          body?: string
          channel?: string
          created_at?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      sophie_messages: {
        Row: {
          cards: NonNullable<Json>
          content: string
          context: NonNullable<Json>
          conversation_id: string
          created_at: string
          error: string | null
          id: string
          input_tokens: number | null
          latency_ms: number | null
          model: string | null
          output_tokens: number | null
          provider: string | null
          role: string
          status: string
          tools: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cards?: NonNullable<Json>
          content?: string
          context?: NonNullable<Json>
          conversation_id: string
          created_at?: string
          error?: string | null
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          model?: string | null
          output_tokens?: number | null
          provider?: string | null
          role: string
          status?: string
          tools?: string[]
          user_id: string
        }
        Update: {
          cards?: NonNullable<Json>
          content?: string
          context?: NonNullable<Json>
          conversation_id?: string
          created_at?: string
          error?: string | null
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          model?: string | null
          output_tokens?: number | null
          provider?: string | null
          role?: string
          status?: string
          tools?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sophie_messages_conversation_id_user_id_fkey"
            columns: ["conversation_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sophie_conversations"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      sophie_notifications: {
        Row: {
          company_id: string | null
          counts: Json | null
          created_at: string
          delivery_key: string
          detected_at: string | null
          emailed_at: string | null
          event_at: string | null
          id: string
          kind: string
          period_end: string | null
          period_start: string | null
          read_at: string | null
          signal_id: string | null
          source: string
          source_url: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id?: string | null
          counts?: Json | null
          created_at?: string
          delivery_key: string
          detected_at?: string | null
          emailed_at?: string | null
          event_at?: string | null
          id?: string
          kind: string
          period_end?: string | null
          period_start?: string | null
          read_at?: string | null
          signal_id?: string | null
          source: string
          source_url?: string | null
          title: string
          user_id: string
        }
        Update: {
          company_id?: string | null
          counts?: Json | null
          created_at?: string
          delivery_key?: string
          detected_at?: string | null
          emailed_at?: string | null
          event_at?: string | null
          id?: string
          kind?: string
          period_end?: string | null
          period_start?: string | null
          read_at?: string | null
          signal_id?: string | null
          source?: string
          source_url?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sophie_notifications_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "sophie_notifications_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "company_signals"
            referencedColumns: ["id"]
          },
        ]
      }
      sophie_preferences: {
        Row: {
          alerts_since: string | null
          alerts_through: string | null
          by_email: boolean
          digest_from: string | null
          frequency: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alerts_since?: string | null
          alerts_through?: string | null
          by_email?: boolean
          digest_from?: string | null
          frequency: string
          user_id: string
        }
        Update: {
          alerts_since?: string | null
          alerts_through?: string | null
          by_email?: boolean
          digest_from?: string | null
          frequency?: string
          user_id?: string
        }
        Relationships: []
      }
      sophie_suggestion_states: {
        Row: {
          created_at: string
          key: string
          status: string
          until: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          status?: string
          until?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          key?: string
          status?: string
          until?: string | null
          user_id?: string
        }
        Relationships: []
      }
      support_requests: {
        Row: {
          created_at: string
          email: string
          id: string
          message: string
          name: string
          topic: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          topic: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          topic?: string
          user_id?: string | null
        }
        Relationships: []
      }
      unidentified_job_offers: {
        Row: {
          company_id: string | null
          contract_type: string | null
          created_at: string
          description: string | null
          external_id: string
          id: string
          location: string | null
          published_at: string | null
          signal_type: string
          source: string
          status: string
          title: string
          updated_at: string
          url: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id?: string | null
          contract_type?: string | null
          created_at?: string
          description?: string | null
          external_id: string
          id?: string
          location?: string | null
          published_at?: string | null
          signal_type: string
          source?: string
          status?: string
          title: string
          updated_at?: string
          url?: string | null
          user_id: string
        }
        Update: {
          company_id?: string | null
          contract_type?: string | null
          created_at?: string
          description?: string | null
          external_id?: string
          id?: string
          location?: string | null
          published_at?: string | null
          signal_type?: string
          source?: string
          status?: string
          title?: string
          updated_at?: string
          url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "unidentified_job_offers_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "unidentified_job_offers_signal_type_fkey"
            columns: ["signal_type"]
            isOneToOne: false
            referencedRelation: "signal_types"
            referencedColumns: ["key"]
          },
        ]
      }
      user_api_keys: {
        Row: {
          created_at: string
          key_hint: string
          model: string | null
          provider: string
          secret_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key_hint: string
          model?: string | null
          provider: string
          secret_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          key_hint?: string
          model?: string | null
          provider?: string
          secret_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_profiles: {
        Row: {
          ai_provider: string | null
          avatar_url: string | null
          business_name: string | null
          companies_view: string
          created_at: string | null
          first_name: string | null
          id: string
          message_pitch: string | null
          message_signature: string | null
          message_style: string | null
          onboarding_completed: boolean | null
          profession_key: string | null
          selected_theme: string | null
          sophie_auto_open: boolean
          sophie_daily_messages: number
          sophie_suggestions: boolean
          timezone: string
          updated_at: string | null
          whatsapp_daily_limit: number
        }
        ComputedFields: never
        Insert: {
          ai_provider?: string | null
          avatar_url?: string | null
          business_name?: string | null
          companies_view?: string
          created_at?: string | null
          first_name?: string | null
          id: string
          message_pitch?: string | null
          message_signature?: string | null
          message_style?: string | null
          onboarding_completed?: boolean | null
          profession_key?: string | null
          selected_theme?: string | null
          sophie_auto_open?: boolean
          sophie_daily_messages?: number
          sophie_suggestions?: boolean
          timezone?: string
          updated_at?: string | null
          whatsapp_daily_limit?: number
        }
        Update: {
          ai_provider?: string | null
          avatar_url?: string | null
          business_name?: string | null
          companies_view?: string
          created_at?: string | null
          first_name?: string | null
          id?: string
          message_pitch?: string | null
          message_signature?: string | null
          message_style?: string | null
          onboarding_completed?: boolean | null
          profession_key?: string | null
          selected_theme?: string | null
          sophie_auto_open?: boolean
          sophie_daily_messages?: number
          sophie_suggestions?: boolean
          timezone?: string
          updated_at?: string | null
          whatsapp_daily_limit?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_profiles_profession_key_fkey"
            columns: ["profession_key"]
            isOneToOne: false
            referencedRelation: "professions"
            referencedColumns: ["key"]
          },
        ]
      }
    }
    Views: {
      contact_outreach: {
        Row: {
          company_id: string | null
          contact_id: string | null
          last_reply_at: string | null
          last_sent_at: string | null
          sent_count: number | null
          status: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "company_contacts_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      exchange_follow_ups: {
        Row: {
          company_id: string | null
          contact_id: string | null
          follow_up_number: number | null
          interaction_id: string | null
          occurred_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "company_interactions_company_id_user_id_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "company_interactions_contact_id_company_id_fkey"
            columns: ["contact_id", "company_id"]
            isOneToOne: false
            referencedRelation: "company_contacts"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "company_interactions_contact_id_company_id_fkey"
            columns: ["contact_id", "company_id"]
            isOneToOne: false
            referencedRelation: "contact_outreach"
            referencedColumns: ["contact_id", "company_id"]
          },
        ]
      }
      reminders_open: {
        Row: {
          company_id: string | null
          company_kind: string | null
          company_name: string | null
          created_at: string | null
          created_via: string | null
          days_until: number | null
          due_at: string | null
          due_on: string | null
          id: string | null
          is_due: boolean | null
          is_overdue: boolean | null
          priority: string | null
          timezone: string | null
          title: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "reminders_company_fkey"
            columns: ["company_id", "user_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
    }
    Functions: {
      account_clock: {
        Args: { p_day?: string; p_time?: string }
        Returns: {
          at: string
          timezone: string
          today: string
        }[]
      }
      account_plan: { Args: { p_user_id: string }; Returns: string }
      advance_linkedin_sequence: {
        Args: { p_sequence_id: string; p_step: string }
        Returns: {
          automation_error: string | null
          automation_error_at: string | null
          connected_at: string | null
          contact_id: string
          created_at: string
          follow_up_1: string | null
          follow_up_1_at: string | null
          follow_up_2: string | null
          follow_up_2_at: string | null
          id: string
          invited_at: string | null
          last_checked_at: string | null
          list_id: string | null
          message: string | null
          message_angle: string | null
          messaged_at: string | null
          profile_urn: string | null
          replied_at: string | null
          status: string
          stopped_at: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "linkedin_sequences"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      apply_data_retention: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      attach_individual_to_company: {
        Args: { p_company_id: string; p_individual_id: string }
        Returns: undefined
      }
      attach_individual_to_new_company: {
        Args: { p_individual_id: string; p_new_company: Json }
        Returns: string
      }
      brevo_contact: { Args: { p_user_id: string }; Returns: Json }
      call_scheduled_function: {
        Args: { p_body: Json; p_function: string; p_timeout_ms: number }
        Returns: number
      }
      claim_due_prospection_runs: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      claim_sophie_emails: {
        Args: Record<PropertyKey, never>
        Returns: {
          counts: Json
          event_at: string
          id: string
          kind: string
          period_end: string
          period_start: string
          source: string
          source_url: string
          title: string
          user_id: string
        }[]
      }
      company_match_candidates: {
        Args: { p_candidates: Json }
        Returns: {
          country: string
          domain: string
          exclude_id: string
          idx: number
          name_key: string
          reg: string
        }[]
      }
      company_name_key: { Args: { p_name: string }; Returns: string }
      compute_company_score: {
        Args: { p_company_id: string }
        Returns: {
          elimination_reason: string
          icp_profile_id: string
          is_eliminated: boolean
          reasons: Json
          score: number
        }[]
      }
      compute_company_score_v2: {
        Args: { p_company_id: string }
        Returns: {
          elimination_reason: string
          factors: Json
          icp_profile_id: string
          is_eliminated: boolean
          score: number
          version: string
        }[]
      }
      compute_next_prospection_run: {
        Args: {
          p_after: string
          p_days: number[]
          p_hour: number
          p_tz: string
        }
        Returns: string
      }
      create_prospect: {
        Args: { p_company_id: string; p_contact: Json; p_new_company: Json }
        Returns: {
          company_created: boolean
          company_id: string
          contact_id: string
        }[]
      }
      default_stage_role: { Args: { p_name: string }; Returns: string }
      delete_my_api_key: { Args: { p_provider: string }; Returns: undefined }
      deliver_sophie_notifications: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      department_region: { Args: { p_code: string }; Returns: string }
      hit_my_mcp_call: { Args: Record<PropertyKey, never>; Returns: Json }
      hit_my_rate_limit: {
        Args: { p_action: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      hit_rate_limit: {
        Args: { p_bucket: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      infer_company_segment: {
        Args: {
          p_kind: string
          p_naf: string
          p_name: string
          p_notes: string
          p_size: string
        }
        Returns: string
      }
      initialize_prospection_defaults: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      is_oauth_client: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_valid_cron_secret: { Args: { p_secret: string }; Returns: boolean }
      is_valid_timezone: { Args: { p_timezone: string }; Returns: boolean }
      linkedin_send_caps: { Args: Record<PropertyKey, never>; Returns: Json }
      log_my_data_access: {
        Args: { p_action: string; p_details?: Json }
        Returns: undefined
      }
      match_companies: {
        Args: { p_candidates: Json; p_user_id: string }
        Returns: {
          candidate_index: number
          company_id: string
          company_name: string
          matched_by: string
        }[]
      }
      match_company_refs: {
        Args: { p_candidates: Json; p_user_id: string }
        Returns: {
          candidate_index: number
          company_id: string
          company_name: string
          earlier_index: number
          matched_by: string
          preference: number
        }[]
      }
      opt_out_by_token: { Args: { p_token: string }; Returns: string }
      preview_my_retention: {
        Args: { p_months: number }
        Returns: {
          companies: number
          contacts: number
        }[]
      }
      purge_my_inactive_prospects: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_company_signals: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_mcp_tool_calls: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_sophie_conversations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_user_inactive_prospects: {
        Args: { p_trigger: string; p_user_id: string }
        Returns: number
      }
      redeem_trial_code: { Args: { p_code: string }; Returns: Json }
      read_user_api_key: {
        Args: { p_provider: string; p_user_id: string }
        Returns: {
          api_key: string
          model: string
        }[]
      }
      release_sophie_emails: { Args: { p_ids: string[] }; Returns: undefined }
      rescore_companies_with_expired_signals: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      retention_candidate_companies: {
        Args: { p_months: number; p_user_id: string }
        Returns: {
          company_id: string
        }[]
      }
      save_my_api_key: {
        Args: { p_key: string; p_model?: string; p_provider: string }
        Returns: undefined
      }
      score_company: { Args: { p_company_id: string }; Returns: undefined }
      search_prospects: {
        Args: { p_limit?: number; p_query?: string; p_stage_kinds?: string[] }
        Returns: {
          city: string
          company_id: string
          engaged_at: string
          kind: string
          last_interaction_at: string
          matched_contact: string
          matched_on: string
          name: string
          next_reminder_on: string
          stage_kind: string
          stage_name: string
          website: string
        }[]
      }
      set_sophie_preferences:
        | {
            Args: { p_digest: boolean; p_frequency: string }
            Returns: undefined
          }
        | {
            Args: { p_digest: boolean; p_email: boolean; p_frequency: string }
            Returns: undefined
          }
      signal_event_from_evidence: {
        Args: { p_evidence: Json }
        Returns: string
      }
      signal_source_from_evidence: {
        Args: { p_evidence: Json; p_type: string }
        Returns: string
      }
      simplify_pipeline: { Args: { p_steps: string[] }; Returns: Json }
      site_signal_allowed: {
        Args: { p_profession: string; p_type: string }
        Returns: boolean
      }
      stage_role_fits: {
        Args: { p_kind: string; p_role: string }
        Returns: boolean
      }
      submit_support_request: {
        Args: {
          p_email: string
          p_ip?: string
          p_message: string
          p_name: string
          p_topic: string
        }
        Returns: boolean
      }
      suggest_search_keywords: {
        Args: { p_query: string }
        Returns: {
          keyword: string
        }[]
      }
      sync_tech_stack_signal: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      trial_code_available: { Args: { p_code: string }; Returns: boolean }
      user_profession: { Args: { p_user_id: string }; Returns: string }
      website_domain_of: { Args: { p_website: string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  storage: {
    Tables: {
      bucket_lifecycle_states: {
        Row: {
          bucket_id: string
          claim_id: string | null
          claim_until: string | null
          continuation: Json | null
          failure_count: number
          generation: string | null
          last_completed_at: string | null
          last_error: Json | null
          last_result: Json | null
          last_started_at: string | null
          last_success_at: string | null
          next_run_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          claim_id?: string | null
          claim_until?: string | null
          continuation?: Json | null
          failure_count?: number
          generation?: string | null
          last_completed_at?: string | null
          last_error?: Json | null
          last_result?: Json | null
          last_started_at?: string | null
          last_success_at?: string | null
          next_run_at?: string | null
          updated_at?: string
        }
        Update: {
          bucket_id?: string
          claim_id?: string | null
          claim_until?: string | null
          continuation?: Json | null
          failure_count?: number
          generation?: string | null
          last_completed_at?: string | null
          last_error?: Json | null
          last_result?: Json | null
          last_started_at?: string | null
          last_success_at?: string | null
          next_run_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bucket_lifecycle_states_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: true
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      buckets: {
        Row: {
          allowed_mime_types: string[] | null
          avif_autodetection: boolean | null
          created_at: string | null
          file_size_limit: number | null
          id: string
          lifecycle_configuration: Json | null
          lifecycle_configuration_generation: string | null
          name: string
          owner: string | null
          owner_id: string | null
          public: boolean | null
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string | null
          versioning_status: string
        }
        ComputedFields: never
        Insert: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id: string
          lifecycle_configuration?: Json | null
          lifecycle_configuration_generation?: string | null
          name: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
          versioning_status?: string
        }
        Update: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id?: string
          lifecycle_configuration?: Json | null
          lifecycle_configuration_generation?: string | null
          name?: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
          versioning_status?: string
        }
        Relationships: []
      }
      buckets_analytics: {
        Row: {
          created_at: string
          deleted_at: string | null
          format: string
          id: string
          name: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      buckets_vectors: {
        Row: {
          created_at: string
          id: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      lifecycle_abandoned_artifacts: {
        Row: {
          attempted_at: string
          bucket_id: string
          key: string
          name: string
          version: string | null
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          bucket_id: string
          key: string
          name: string
          version?: string | null
        }
        Update: {
          attempted_at?: string
          bucket_id?: string
          key?: string
          name?: string
          version?: string | null
        }
        Relationships: []
      }
      migrations: {
        Row: {
          executed_at: string | null
          hash: string
          id: number
          name: string
        }
        ComputedFields: never
        Insert: {
          executed_at?: string | null
          hash: string
          id: number
          name: string
        }
        Update: {
          executed_at?: string | null
          hash?: string
          id?: number
          name?: string
        }
        Relationships: []
      }
      objects: {
        Row: {
          archived_at: string | null
          bucket_id: string | null
          created_at: string | null
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          last_accessed_at: string | null
          metadata: Json | null
          name: string | null
          owner: string | null
          owner_id: string | null
          path_tokens: string[] | null
          updated_at: string | null
          user_metadata: Json | null
          version: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          is_delete_marker?: boolean
          is_versioned?: boolean
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: never
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Update: {
          archived_at?: string | null
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          is_delete_marker?: boolean
          is_versioned?: boolean
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: never
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "objects_bucketId_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads: {
        Row: {
          bucket_id: string
          created_at: string
          id: string
          in_progress_size: number
          key: string
          metadata: Json | null
          owner_id: string | null
          upload_signature: string
          user_metadata: Json | null
          version: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          created_at?: string
          id: string
          in_progress_size?: number
          key: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature: string
          user_metadata?: Json | null
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          id?: string
          in_progress_size?: number
          key?: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature?: string
          user_metadata?: Json | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads_parts: {
        Row: {
          bucket_id: string
          created_at: string
          etag: string
          id: string
          key: string
          owner_id: string | null
          part_number: number
          size: number
          upload_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          created_at?: string
          etag: string
          id?: string
          key: string
          owner_id?: string | null
          part_number: number
          size?: number
          upload_id: string
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          etag?: string
          id?: string
          key?: string
          owner_id?: string | null
          part_number?: number
          size?: number
          upload_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_parts_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "s3_multipart_uploads_parts_upload_id_fkey"
            columns: ["upload_id"]
            isOneToOne: false
            referencedRelation: "s3_multipart_uploads"
            referencedColumns: ["id"]
          },
        ]
      }
      vector_indexes: {
        Row: {
          bucket_id: string
          created_at: string
          data_type: string
          dimension: number
          distance_metric: string
          id: string
          metadata_configuration: Json | null
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          created_at?: string
          data_type: string
          dimension: number
          distance_metric: string
          id?: string
          metadata_configuration?: Json | null
          name: string
          updated_at?: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          data_type?: string
          dimension?: number
          distance_metric?: string
          id?: string
          metadata_configuration?: Json | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vector_indexes_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets_vectors"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      allow_any_operation: {
        Args: { expected_operations: string[] }
        Returns: boolean
      }
      allow_only_operation: {
        Args: { expected_operation: string }
        Returns: boolean
      }
      can_insert_object: {
        Args: { bucketid: string; metadata: Json; name: string; owner: string }
        Returns: undefined
      }
      delete_lifecycle_objects: {
        Args: { object_ids: string[] }
        Returns: {
          id: string
          is_delete_marker: boolean
          metadata: Json
        }[]
      }
      extension: { Args: { name: string }; Returns: string }
      filename: { Args: { name: string }; Returns: string }
      foldername: { Args: { name: string }; Returns: string[] }
      get_common_prefix: {
        Args: { p_delimiter: string; p_key: string; p_prefix: string }
        Returns: string
      }
      get_size_by_bucket: {
        Args: { delete_markers?: string; noncurrent_versions?: string }
        Returns: {
          bucket_id: string
          size: number
        }[]
      }
      list_multipart_uploads_with_delimiter: {
        Args: {
          bucket_id: string
          delimiter_param: string
          max_keys?: number
          next_key_token?: string
          next_upload_token?: string
          prefix_param: string
          raw_prefix_param?: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
        }[]
      }
      list_objects_with_delimiter: {
        Args: {
          _bucket_id: string
          delete_markers?: string
          delimiter_param: string
          max_keys?: number
          next_token?: string
          next_token_archived_at?: string
          next_token_version?: string
          noncurrent_versions?: string
          prefix_param: string
          sort_order?: string
          start_after?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
      operation: { Args: Record<PropertyKey, never>; Returns: string }
      reconcile_lifecycle_state: {
        Args: { policy_changed: boolean; target_bucket_id: string }
        Returns: undefined
      }
      search: {
        Args: {
          bucketname: string
          delete_markers?: string
          levels?: number
          limits?: number
          noncurrent_versions?: string
          offsets?: number
          prefix: string
          search?: string
          sortcolumn?: string
          sortorder?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
      search_by_timestamp: {
        Args: {
          delete_markers?: string
          noncurrent_versions?: string
          p_bucket_id: string
          p_level: number
          p_limit: number
          p_prefix: string
          p_sort_column: string
          p_sort_column_after: string
          p_sort_order: string
          p_start_after: string
          p_start_after_version?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
      search_v2: {
        Args: {
          bucket_name: string
          delete_markers?: string
          levels?: number
          limits?: number
          noncurrent_versions?: string
          prefix: string
          sort_column?: string
          sort_column_after?: string
          sort_order?: string
          start_after?: string
          start_after_archived_at?: string
          start_after_is_continuation?: boolean
          start_after_version?: string
        }
        Returns: {
          archived_at: string
          created_at: string
          id: string
          is_delete_marker: boolean
          is_versioned: boolean
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
          version: string
        }[]
      }
    }
    Enums: {
      buckettype: "STANDARD" | "ANALYTICS" | "VECTOR"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
  storage: {
    Enums: {
      buckettype: ["STANDARD", "ANALYTICS", "VECTOR"],
    },
  },
} as const
