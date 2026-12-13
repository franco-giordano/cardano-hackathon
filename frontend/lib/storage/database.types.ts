
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {

  "public": {
          Tables: {
            "campaign_requests": {
                  Row: {
                    "chain": string,"created_at": string,"draft_id": string | null,"id": string,"request": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "chain": string,"created_at"?: string,"draft_id"?: string | null,"id": string,"request": NonNullable<Json>
                  }
                  Update: {
                    "chain"?: string,"created_at"?: string,"draft_id"?: string | null,"id"?: string,"request"?: NonNullable<Json>
                  }
                  Relationships: [

                  ]
                },"campaigns": {
                  Row: {
                    "chain": string,"created_at": string,"deployment": NonNullable<Json>,"gallery": NonNullable<Json>,"gallery_revision": string | null,"id": string,"neighborhood": string,"photo": string | null,"photo_alt": string,"purpose": string,"shop": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chain": string,"created_at"?: string,"deployment": NonNullable<Json>,"gallery"?: NonNullable<Json>,"gallery_revision"?: string | null,"id": string,"neighborhood": string,"photo"?: string | null,"photo_alt": string,"purpose": string,"shop": string,"updated_at"?: string
                  }
                  Update: {
                    "chain"?: string,"created_at"?: string,"deployment"?: NonNullable<Json>,"gallery"?: NonNullable<Json>,"gallery_revision"?: string | null,"id"?: string,"neighborhood"?: string,"photo"?: string | null,"photo_alt"?: string,"purpose"?: string,"shop"?: string,"updated_at"?: string
                  }
                  Relationships: [

                  ]
                },"transaction_drafts": {
                  Row: {
                    "amount": string | null,"campaign_id": string,"chain": string,"created_at": string,"expires_at": string,"id": string,"merchant": string,"operation": string,"publication": Json | null,"stage": string,"tx": NonNullable<Json>,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: string | null,"campaign_id": string,"chain": string,"created_at"?: string,"expires_at": string,"id": string,"merchant": string,"operation": string,"publication"?: Json | null,"stage": string,"tx": NonNullable<Json>,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "amount"?: string | null,"campaign_id"?: string,"chain"?: string,"created_at"?: string,"expires_at"?: string,"id"?: string,"merchant"?: string,"operation"?: string,"publication"?: Json | null,"stage"?: string,"tx"?: NonNullable<Json>,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [

                  ]
                },"transaction_submissions": {
                  Row: {
                    "campaign_id": string,"chain": string,"confirmed_at": string | null,"created_at": string,"draft_id": string,"status": string,"tx_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id": string,"chain": string,"confirmed_at"?: string | null,"created_at"?: string,"draft_id": string,"status": string,"tx_hash": string
                  }
                  Update: {
                    "campaign_id"?: string,"chain"?: string,"confirmed_at"?: string | null,"created_at"?: string,"draft_id"?: string,"status"?: string,"tx_hash"?: string
                  }
                  Relationships: [

                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            [_ in never]: never
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {

          }
        }
} as const
