import type { Knex } from 'knex'

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('puzzle_sessions', (table) => {
    table.index(['user_id', 'puzzle_id'], 'idx_puzzle_sessions_user_puzzle')
    table.index(['puzzle_id'], 'idx_puzzle_sessions_puzzle_id')
  })
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('puzzle_sessions', (table) => {
    table.dropIndex(['user_id', 'puzzle_id'], 'idx_puzzle_sessions_user_puzzle')
    table.dropIndex(['puzzle_id'], 'idx_puzzle_sessions_puzzle_id')
  })
}
