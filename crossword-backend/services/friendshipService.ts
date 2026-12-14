import { db } from '../kysely/db'

interface User {
  id: number
  username: string
}

export class FriendshipService {
  /**
   * Get all accepted friends for a user
   */
  static async getFriends(userId: number): Promise<User[]> {
    // Query friendships where user is either user_id_1 or user_id_2
    const friendships = await db
      .selectFrom('friendships')
      .select(['user_id_1', 'user_id_2'])
      .where('status', '=', 'accepted')
      .where((eb) => eb.or([eb('user_id_1', '=', userId), eb('user_id_2', '=', userId)]))
      .execute()

    // Extract friend IDs (the other user in each friendship)
    const friendIds = friendships.map((f) =>
      f.user_id_1 === userId ? f.user_id_2 : f.user_id_1,
    )

    if (friendIds.length === 0) {
      return []
    }

    // Fetch friend user records
    const friends = await db
      .selectFrom('users')
      .select(['id', 'username'])
      .where('id', 'in', friendIds)
      .execute()

    return friends
  }

  /**
   * Get friend IDs only (useful for queries)
   */
  static async getFriendIds(userId: number): Promise<number[]> {
    const friendships = await db
      .selectFrom('friendships')
      .select(['user_id_1', 'user_id_2'])
      .where('status', '=', 'accepted')
      .where((eb) => eb.or([eb('user_id_1', '=', userId), eb('user_id_2', '=', userId)]))
      .execute()

    return friendships.map((f) => (f.user_id_1 === userId ? f.user_id_2 : f.user_id_1))
  }

  /**
   * Check if two users are friends
   */
  static async areFriends(userId1: number, userId2: number): Promise<boolean> {
    const [smallerId, largerId] = userId1 < userId2 ? [userId1, userId2] : [userId2, userId1]

    const friendship = await db
      .selectFrom('friendships')
      .select('id')
      .where('user_id_1', '=', smallerId)
      .where('user_id_2', '=', largerId)
      .where('status', '=', 'accepted')
      .executeTakeFirst()

    return !!friendship
  }

  /**
   * Create a friendship (for CLI script use)
   */
  static async createFriendship(
    userId1: number,
    userId2: number,
    status: 'accepted' | 'pending' = 'accepted',
  ): Promise<void> {
    const [smallerId, largerId] = userId1 < userId2 ? [userId1, userId2] : [userId2, userId1]

    await db
      .insertInto('friendships')
      .values({
        user_id_1: smallerId,
        user_id_2: largerId,
        status,
        requested_by: smallerId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .execute()
  }
}
