import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { db } from '../kysely/db'
import { JWT_SECRET } from '../config'

export class AuthService {
  static async register(
    username: string,
    password: string,
  ): Promise<{ token: string; user: { id: number; username: string; isAdmin: boolean } }> {
    const existingUser = await db
      .selectFrom('users')
      .select('id')
      .where('username', '=', username)
      .executeTakeFirst()
    if (existingUser) {
      throw new Error('Username already exists')
    }

    const hashedPassword = await bcrypt.hash(password, 10)
    let id: number | undefined
    try {
      const inserted = await db
        .insertInto('users')
        .values({ username, password_hash: hashedPassword, is_admin: 0 })
        .executeTakeFirst()
      id = inserted.insertId === undefined ? undefined : Number(inserted.insertId)
    } catch (err: any) {
      if (String(err?.code).startsWith('SQLITE_CONSTRAINT') || /UNIQUE constraint failed/i.test(String(err?.message))) {
        throw new Error('Username already exists')
      }
      throw err
    }

    if (!id) {
      throw new Error('Failed to create user')
    }

    const token = jwt.sign({ id, username, isAdmin: false }, JWT_SECRET, { expiresIn: '120d' })
    return { token, user: { id, username, isAdmin: false } }
  }

  static async login(
    username: string,
    password: string,
  ): Promise<{ token: string; user: { id: number; username: string; isAdmin: boolean } }> {
    const user = await db
      .selectFrom('users')
      .selectAll()
      .where('username', '=', username)
      .executeTakeFirst()
    if (!user) {
      throw new Error('Invalid credentials')
    }

    const validPassword = await bcrypt.compare(password, user.password_hash)
    if (!validPassword) {
      throw new Error('Invalid credentials')
    }

    const isAdmin = Boolean(user.is_admin)
    const token = jwt.sign({ id: user.id, username: user.username, isAdmin }, JWT_SECRET, { expiresIn: '120d' })
    return { token, user: { id: user.id, username: user.username, isAdmin } }
  }
}
