import { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from 'lib/prisma';

/**
 * GET /api/users/search?q=<query>
 * Searches users of our User table (filled by the tracker user sync) by display name or login.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const q = (typeof req.query.q === 'string' ? req.query.q : '').trim();
  if (q.length < 2) {
    return res.status(200).json({ users: [] });
  }

  try {
    const users = await prisma.user.findMany({
      where: {
        OR: [{ display: { contains: q, mode: 'insensitive' } }, { login: { contains: q, mode: 'insensitive' } }],
      },
      orderBy: { display: 'asc' },
      take: 20,
    });
    return res.status(200).json({
      users: users.map((u) => ({
        uid: u.uid.toString(),
        login: u.login,
        email: u.email,
        display: u.display || u.login,
        position: u.position || '',
      })),
    });
  } catch (error) {
    console.error('Error searching users:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
