import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Prisma, Role, RoomStatus } from '@prisma/client';
import app from '../app.js';
import { generateToken } from '../utils/jwt.util.js';
import { roomRepository, RoomDetailRecord } from '../repositories/room.repository.js';
import { AppError } from '../utils/error.util.js';
import { cloudinaryMediaService } from '../services/cloudinary-media.service.js';
import {
  drainBackgroundTasks,
  pendingBackgroundTaskCount,
} from '../utils/background-tasks.util.js';
import { MAX_ROOM_IMAGE_FILES } from '../utils/image-signature.util.js';

// Prevent real DB access during unit tests
vi.mock('../utils/prisma.util.js', () => ({ default: {}, prisma: {} }));

const validUuid1 = '11111111-1111-4111-8111-111111111111';
const validUuid2 = '22222222-2222-4222-8222-222222222222';
const roomId1 = '33333333-3333-4333-8333-333333333333';

const adminToken = generateToken({ sub: 'admin-uuid-1', role: Role.ADMIN });
const customerToken = generateToken({ sub: 'customer-uuid-1', role: Role.CUSTOMER });

const mockRoomFixture = (override?: Partial<RoomDetailRecord>): RoomDetailRecord => ({
  id: roomId1,
  name: 'Executive Boardroom',
  description: 'Spacious room with modern amenities',
  capacity: 12,
  pricePerHour: new Prisma.Decimal('350.00'),
  status: RoomStatus.AVAILABLE,
  images: [
    {
      id: 'img-1',
      imageUrl: 'https://images.example.com/cover.jpg',
      isPrimary: true,
      createdAt: new Date('2026-01-01T10:00:00Z'),
    },
    {
      id: 'img-2',
      imageUrl: 'https://images.example.com/side.jpg',
      isPrimary: false,
      createdAt: new Date('2026-01-01T10:05:00Z'),
    },
  ],
  amenities: [
    {
      amenity: {
        id: validUuid1,
        name: '4K Projector',
        icon: 'projector',
        description: 'Ultra HD projector',
      },
    },
    {
      amenity: {
        id: validUuid2,
        name: 'Wi-Fi 6',
        icon: 'wifi',
        description: 'Super fast internet',
      },
    },
  ],
  ...override,
});

describe('Admin Room Management API (/api/v1/admin/rooms)', () => {
  beforeEach(() => {
    vi.spyOn(roomRepository, 'findManyAndCount').mockResolvedValue([1, [mockRoomFixture()]]);
    vi.spyOn(roomRepository, 'findById').mockResolvedValue(mockRoomFixture());
    vi.spyOn(roomRepository, 'createWithRelations').mockResolvedValue(mockRoomFixture());
    vi.spyOn(roomRepository, 'updateWithRelations').mockResolvedValue({
      record: mockRoomFixture(),
      removedPublicIds: [],
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('Authentication & RBAC Controls', () => {
    it('returns 401 UNAUTHORIZED when no token is provided to GET /api/v1/admin/rooms', async () => {
      const res = await request(app).get('/api/v1/admin/rooms');
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 UNAUTHORIZED when no token is provided to POST /api/v1/admin/rooms', async () => {
      const res = await request(app).post('/api/v1/admin/rooms').send({
        name: 'Test Room',
        capacity: 4,
        pricePerHour: '100.00',
      });
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 UNAUTHORIZED when no token is provided to PATCH /api/v1/admin/rooms/:id', async () => {
      const res = await request(app).patch(`/api/v1/admin/rooms/${roomId1}`).send({
        name: 'Updated Name',
      });
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 UNAUTHORIZED when no token is provided to GET /api/v1/admin/rooms/:id (AC4)', async () => {
      const res = await request(app).get(`/api/v1/admin/rooms/${roomId1}`);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 FORBIDDEN when CUSTOMER accesses GET /api/v1/admin/rooms/:id (AC4)', async () => {
      const res = await request(app)
        .get(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it('returns 403 FORBIDDEN when CUSTOMER accesses GET /api/v1/admin/rooms', async () => {
      const res = await request(app)
        .get('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it('returns 403 FORBIDDEN when CUSTOMER accesses POST /api/v1/admin/rooms', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          name: 'Test Room',
          capacity: 4,
          pricePerHour: '100.00',
        });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it('returns 403 FORBIDDEN when CUSTOMER accesses PATCH /api/v1/admin/rooms/:id', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          name: 'Updated Name',
        });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });
  });

  describe('GET /api/v1/admin/rooms (Admin List Access)', () => {
    it('returns 200 and room list with pagination when called by ADMIN', async () => {
      const res = await request(app)
        .get('/api/v1/admin/rooms?page=1&limit=10')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].name).toBe('Executive Boardroom');
      expect(roomRepository.findManyAndCount).toHaveBeenCalledWith({
        page: 1,
        limit: 10,
        sort: 'newest',
        includeArchived: true,
      });
    });

    it('supports status query filter including ARCHIVED (AC2)', async () => {
      const res = await request(app)
        .get('/api/v1/admin/rooms?status=ARCHIVED')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(roomRepository.findManyAndCount).toHaveBeenCalledWith({
        page: 1,
        limit: 10,
        sort: 'newest',
        status: RoomStatus.ARCHIVED,
        includeArchived: true,
      });
    });

    it('rejects invalid status filter on GET /api/v1/admin/rooms', async () => {
      const res = await request(app)
        .get('/api/v1/admin/rooms?status=UNKNOWN')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/admin/rooms/:id (Admin Detail Access - AC4)', () => {
    it('returns 200 and room detail for ADMIN even when room is ARCHIVED', async () => {
      vi.mocked(roomRepository.findById).mockResolvedValue(
        mockRoomFixture({ status: RoomStatus.ARCHIVED }),
      );

      const res = await request(app)
        .get(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(roomId1);
      expect(res.body.data.status).toBe('ARCHIVED');
      expect(roomRepository.findById).toHaveBeenCalledWith(roomId1);
    });

    it('returns 404 ROOM_NOT_FOUND when room does not exist', async () => {
      vi.mocked(roomRepository.findById).mockResolvedValue(null);

      const res = await request(app)
        .get(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
      expect(res.body.code).toBe('ROOM_NOT_FOUND');
    });

    it('rejects invalid UUID format for room id', async () => {
      const res = await request(app)
        .get('/api/v1/admin/rooms/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /api/v1/admin/rooms (Create Room)', () => {
    const validCreatePayload = {
      name: 'Creative Studio',
      description: 'Well equipped studio space',
      capacity: 8,
      pricePerHour: '250.00',
      amenityIds: [validUuid1, validUuid2],
      images: [
        { imageUrl: 'https://images.example.com/studio1.jpg', isPrimary: true },
        { imageUrl: 'https://images.example.com/studio2.jpg', isPrimary: false },
      ],
    };

    it('creates a room successfully and returns 201 with RoomDetail', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validCreatePayload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Tạo phòng thành công');
      expect(res.body.data.id).toBe(roomId1);
      expect(res.body.data.pricePerHour).toBe('350.00');
      expect(roomRepository.createWithRelations).toHaveBeenCalledWith({
        name: 'Creative Studio',
        description: 'Well equipped studio space',
        capacity: 8,
        pricePerHour: '250.00',
        amenityIds: [validUuid1, validUuid2],
        images: validCreatePayload.images,
      });
    });

    it('allows creating room without optional description, amenities, and images', async () => {
      const minimalPayload = {
        name: 'Minimal Room',
        capacity: 2,
        pricePerHour: 100,
      };

      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(minimalPayload);

      expect(res.status).toBe(201);
      expect(roomRepository.createWithRelations).toHaveBeenCalledWith({
        name: 'Minimal Room',
        description: undefined,
        capacity: 2,
        pricePerHour: '100.00',
        amenityIds: [],
        images: [],
      });
    });

    it('normalizes empty description to null', async () => {
      const payload = {
        name: 'Room Empty Desc',
        description: '   ',
        capacity: 4,
        pricePerHour: '120.00',
      };

      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);

      expect(res.status).toBe(201);
      expect(roomRepository.createWithRelations).toHaveBeenCalledWith(
        expect.objectContaining({
          description: null,
        }),
      );
    });

    it('rejects creation when name is missing or empty', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: '   ',
          capacity: 4,
          pricePerHour: '100.00',
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects creation when name exceeds 191 characters', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'A'.repeat(192),
          capacity: 4,
          pricePerHour: '100.00',
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it.each([0, -1, 3.5, 'abc', 2_147_483_648])(
      'rejects invalid capacity: %s',
      async (capacity) => {
        const res = await request(app)
          .post('/api/v1/admin/rooms')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            name: 'Valid Name',
            capacity,
            pricePerHour: '100.00',
          });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      },
    );

    it.each([0, '0', '0.00', -10, '-10.00', 'not-a-number', '10.555', 100000000])(
      'rejects invalid pricePerHour: %s',
      async (pricePerHour) => {
        const res = await request(app)
          .post('/api/v1/admin/rooms')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            name: 'Valid Name',
            capacity: 4,
            pricePerHour,
          });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      },
    );

    it.each([10.555, '10.555'])(
      'returns consistent decimal limit message for number and string on POST: %s',
      async (pricePerHour) => {
        const res = await request(app)
          .post('/api/v1/admin/rooms')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            name: 'Valid Name',
            capacity: 4,
            pricePerHour,
          });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              field: 'pricePerHour',
              message: 'Đơn giá tối đa 2 chữ số thập phân',
            }),
          ]),
        );
      },
    );

    it('returns 409 ROOM_NAME_CONFLICT when roomRepository throws duplicate name error', async () => {
      vi.mocked(roomRepository.createWithRelations).mockRejectedValueOnce(
        new AppError('ROOM_NAME_CONFLICT', 'Tên phòng đã tồn tại', 409, [
          { field: 'name', message: 'Tên phòng đã tồn tại' },
        ]),
      );

      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Existing Boardroom',
          capacity: 4,
          pricePerHour: '100.00',
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_NAME_CONFLICT');
      expect(res.body.message).toBe('Tên phòng đã tồn tại');
      expect(res.body.details).toEqual([{ field: 'name', message: 'Tên phòng đã tồn tại' }]);
    });

    it('rejects duplicate amenityIds', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Duplicate Amenities',
          capacity: 4,
          pricePerHour: '100.00',
          amenityIds: [validUuid1, validUuid1],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects invalid image URL format', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Invalid Image',
          capacity: 4,
          pricePerHour: '100.00',
          images: [{ imageUrl: 'ftp://not-http.com/image.png', isPrimary: true }],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('accepts MAX_ROOM_IMAGE_FILES images and rejects more than MAX_ROOM_IMAGE_FILES on POST', async () => {
      const tenImages = Array.from({ length: MAX_ROOM_IMAGE_FILES }, (_, i) => ({
        imageUrl: `https://example.com/img-${i + 1}.jpg`,
        isPrimary: i === 0,
      }));
      const okRes = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Ten Images Room',
          capacity: 4,
          pricePerHour: '100.00',
          images: tenImages,
        });
      expect(okRes.status).toBe(201);

      const elevenImages = [
        ...tenImages,
        { imageUrl: 'https://example.com/img-11.jpg', isPrimary: false },
      ];
      const failRes = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Eleven Images Room',
          capacity: 4,
          pricePerHour: '100.00',
          images: elevenImages,
        });
      expect(failRes.status).toBe(400);
      expect(failRes.body.code).toBe('VALIDATION_ERROR');
      expect(failRes.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'images',
            message: `Mỗi phòng chỉ được có tối đa ${MAX_ROOM_IMAGE_FILES} ảnh`,
          }),
        ]),
      );
      expect(roomRepository.createWithRelations).toHaveBeenCalledTimes(1);
    });

    it('allows http:// outside production, rejects http:// in production, and allows https:// in production on POST', async () => {
      const devRes = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Dev HTTP Room',
          capacity: 4,
          pricePerHour: '100.00',
          images: [{ imageUrl: 'http://example.com/dev.jpg', isPrimary: true }],
        });
      expect(devRes.status).toBe(201);

      vi.stubEnv('NODE_ENV', 'production');
      const prodHttpRes = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Prod HTTP Room',
          capacity: 4,
          pricePerHour: '100.00',
          images: [{ imageUrl: 'http://example.com/prod.jpg', isPrimary: true }],
        });
      expect(prodHttpRes.status).toBe(400);
      expect(prodHttpRes.body.code).toBe('VALIDATION_ERROR');

      const prodHttpsRes = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Prod HTTPS Room',
          capacity: 4,
          pricePerHour: '100.00',
          images: [{ imageUrl: 'https://example.com/prod.jpg', isPrimary: true }],
        });
      expect(prodHttpsRes.status).toBe(201);
    });

    it('rejects duplicate image URLs', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Duplicate Images',
          capacity: 4,
          pricePerHour: '100.00',
          images: [
            { imageUrl: 'https://example.com/img1.jpg', isPrimary: true },
            { imageUrl: 'https://example.com/img1.jpg', isPrimary: false },
          ],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects images when no image is marked as primary', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'No Primary',
          capacity: 4,
          pricePerHour: '100.00',
          images: [
            { imageUrl: 'https://example.com/img1.jpg', isPrimary: false },
            { imageUrl: 'https://example.com/img2.jpg', isPrimary: false },
          ],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects images when multiple images are marked as primary', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Multiple Primary',
          capacity: 4,
          pricePerHour: '100.00',
          images: [
            { imageUrl: 'https://example.com/img1.jpg', isPrimary: true },
            { imageUrl: 'https://example.com/img2.jpg', isPrimary: true },
          ],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects forbidden/unknown fields to prevent mass assignment (e.g. status, id, createdAt)', async () => {
      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Mass Assign',
          capacity: 4,
          pricePerHour: '100.00',
          status: 'MAINTENANCE',
          id: roomId1,
          createdAt: new Date().toISOString(),
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('PATCH /api/v1/admin/rooms/:id (Update Room)', () => {
    it('updates room partially and returns 200 with RoomDetail', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Updated Boardroom',
          capacity: 16,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Cập nhật thông tin phòng thành công');
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(roomId1, {
        name: 'Updated Boardroom',
        capacity: 16,
        auditActor: { id: 'admin-uuid-1', role: Role.ADMIN },
      });
    });

    it('preserves relations when amenityIds or images are omitted', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          pricePerHour: '400.00',
        });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(roomId1, {
        pricePerHour: '400.00',
        auditActor: { id: 'admin-uuid-1', role: Role.ADMIN },
      });
    });

    it('replaces relations when amenityIds or images are provided as non-empty arrays', async () => {
      const newImages = [
        { imageUrl: 'https://images.example.com/new-primary.jpg', isPrimary: true },
      ];

      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amenityIds: [validUuid2],
          images: newImages,
        });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(roomId1, {
        amenityIds: [validUuid2],
        images: newImages,
        auditActor: { id: 'admin-uuid-1', role: Role.ADMIN },
      });
    });

    it('clears relations when amenityIds or images are sent as empty arrays []', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amenityIds: [],
          images: [],
        });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(roomId1, {
        amenityIds: [],
        images: [],
        auditActor: { id: 'admin-uuid-1', role: Role.ADMIN },
      });
    });

    it('accepts MAX_ROOM_IMAGE_FILES images and rejects more than MAX_ROOM_IMAGE_FILES on PATCH', async () => {
      const tenImages = Array.from({ length: MAX_ROOM_IMAGE_FILES }, (_, i) => ({
        imageUrl: `https://example.com/patch-${i + 1}.jpg`,
        isPrimary: i === 0,
      }));
      const okRes = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ images: tenImages });
      expect(okRes.status).toBe(200);

      const elevenImages = [
        ...tenImages,
        { imageUrl: 'https://example.com/patch-11.jpg', isPrimary: false },
      ];
      const failRes = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ images: elevenImages });
      expect(failRes.status).toBe(400);
      expect(failRes.body.code).toBe('VALIDATION_ERROR');
      expect(roomRepository.updateWithRelations).toHaveBeenCalledTimes(1);
    });

    it('rejects http:// image URLs in production on PATCH while accepting https://', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      const failRes = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ images: [{ imageUrl: 'http://example.com/legacy.jpg', isPrimary: true }] });
      expect(failRes.status).toBe(400);
      expect(failRes.body.code).toBe('VALIDATION_ERROR');

      const okRes = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ images: [{ imageUrl: 'HTTPS://example.com/secure.jpg', isPrimary: true }] });
      expect(okRes.status).toBe(200);
    });

    it('tracks Cloudinary image cleanup in background tasks for graceful shutdown', async () => {
      let resolveCleanup!: () => void;
      const cleanupGate = new Promise<void>((resolve) => {
        resolveCleanup = resolve;
      });
      const baselinePending = pendingBackgroundTaskCount();

      vi.mocked(roomRepository.updateWithRelations).mockResolvedValueOnce({
        record: mockRoomFixture({ images: [] }),
        removedPublicIds: ['co-space/rooms/room-1/removed-1'],
      });
      const destroySpy = vi
        .spyOn(cloudinaryMediaService, 'destroyManyImages')
        .mockReturnValueOnce(cleanupGate);

      try {
        const res = await request(app)
          .patch(`/api/v1/admin/rooms/${roomId1}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ images: [] });

        expect(res.status).toBe(200);
        expect(destroySpy).toHaveBeenCalledWith(['co-space/rooms/room-1/removed-1']);
        expect(pendingBackgroundTaskCount()).toBe(baselinePending + 1);

        // Should still be pending before resolving cleanupGate
        await expect(drainBackgroundTasks(20)).resolves.toBe(false);
        expect(pendingBackgroundTaskCount()).toBe(baselinePending + 1);
      } finally {
        resolveCleanup();
      }

      await expect(drainBackgroundTasks(1000)).resolves.toBe(true);
      expect(pendingBackgroundTaskCount()).toBe(baselinePending);
    });

    it('swallows cleanup rejections inside tracked background task without breaking updateRoom', async () => {
      const baselinePending = pendingBackgroundTaskCount();
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(roomRepository.updateWithRelations).mockResolvedValueOnce({
        record: mockRoomFixture({ images: [] }),
        removedPublicIds: ['co-space/rooms/room-1/removed-err'],
      });
      vi.spyOn(cloudinaryMediaService, 'destroyManyImages').mockRejectedValueOnce(
        new Error('Cloudinary timeout'),
      );

      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ images: [] });

      expect(res.status).toBe(200);
      await expect(drainBackgroundTasks(1000)).resolves.toBe(true);
      expect(pendingBackgroundTaskCount()).toBe(baselinePending);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to cleanup removed room images:',
        'Cloudinary timeout',
      );
    });

    it.each([0, '0', '0.00', -10, '-10.00', 'not-a-number', '10.555', 100000000])(
      'rejects invalid pricePerHour on PATCH: %s',
      async (pricePerHour) => {
        const res = await request(app)
          .patch(`/api/v1/admin/rooms/${roomId1}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ pricePerHour });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      },
    );

    it.each([10.555, '10.555'])(
      'returns consistent decimal limit message on PATCH: %s',
      async (pricePerHour) => {
        const res = await request(app)
          .patch(`/api/v1/admin/rooms/${roomId1}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ pricePerHour });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              field: 'pricePerHour',
              message: 'Đơn giá tối đa 2 chữ số thập phân',
            }),
          ]),
        );
      },
    );

    it('returns 409 ROOM_NAME_CONFLICT when updating room to an existing room name', async () => {
      vi.mocked(roomRepository.updateWithRelations).mockRejectedValueOnce(
        new AppError('ROOM_NAME_CONFLICT', 'Tên phòng đã tồn tại', 409, [
          { field: 'name', message: 'Tên phòng đã tồn tại' },
        ]),
      );

      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Another Existing Room' });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_NAME_CONFLICT');
      expect(res.body.message).toBe('Tên phòng đã tồn tại');
      expect(res.body.details).toEqual([{ field: 'name', message: 'Tên phòng đã tồn tại' }]);
    });

    it('rejects empty body {} on PATCH', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects invalid room ID format on PATCH', async () => {
      const res = await request(app)
        .patch('/api/v1/admin/rooms/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Valid' });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('returns 404 ROOM_NOT_FOUND when updating non-existent room', async () => {
      vi.mocked(roomRepository.updateWithRelations).mockRejectedValueOnce(
        new AppError('ROOM_NOT_FOUND', 'Không tìm thấy phòng', 404),
      );

      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Non Existent' });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe('ROOM_NOT_FOUND');
    });

    it('returns 400 INVALID_AMENITY_IDS when any amenityId does not exist', async () => {
      vi.mocked(roomRepository.createWithRelations).mockRejectedValueOnce(
        new AppError('INVALID_AMENITY_IDS', 'Một hoặc nhiều tiện ích không tồn tại', 400, {
          missingIds: [validUuid1],
        }),
      );

      const res = await request(app)
        .post('/api/v1/admin/rooms')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Room Bad Amenities',
          capacity: 4,
          pricePerHour: '100.00',
          amenityIds: [validUuid1],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_AMENITY_IDS');
      expect(res.body.details).toEqual({ missingIds: [validUuid1] });
    });

    it('updates room status to MAINTENANCE and passes it to repository', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'MAINTENANCE' });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(
        roomId1,
        expect.objectContaining({ status: RoomStatus.MAINTENANCE }),
      );
    });

    it('updates room status to AVAILABLE and passes it to repository', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'AVAILABLE' });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(
        roomId1,
        expect.objectContaining({ status: RoomStatus.AVAILABLE }),
      );
    });

    it('updates room status to ARCHIVED and passes it to repository (AC1/AC2)', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'ARCHIVED' });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(
        roomId1,
        expect.objectContaining({ status: RoomStatus.ARCHIVED }),
      );
    });

    it('accepts acknowledgeFutureBookings along with status MAINTENANCE', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'MAINTENANCE', acknowledgeFutureBookings: true });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(
        roomId1,
        expect.objectContaining({
          status: RoomStatus.MAINTENANCE,
          acknowledgeFutureBookings: true,
        }),
      );
    });

    it('accepts acknowledgeFutureBookings along with status ARCHIVED (AC3)', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'ARCHIVED', acknowledgeFutureBookings: true });

      expect(res.status).toBe(200);
      expect(roomRepository.updateWithRelations).toHaveBeenCalledWith(
        roomId1,
        expect.objectContaining({
          status: RoomStatus.ARCHIVED,
          acknowledgeFutureBookings: true,
        }),
      );
    });

    it('rejects acknowledgeFutureBookings when status is neither MAINTENANCE nor ARCHIVED', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'New Name', acknowledgeFutureBookings: true });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');

      const resAvailable = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'AVAILABLE', acknowledgeFutureBookings: true });

      expect(resAvailable.status).toBe(400);
      expect(resAvailable.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects invalid status enum values', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'OUT_OF_SERVICE' });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('returns 409 ROOM_HAS_FUTURE_BOOKINGS when repository throws warning error with details', async () => {
      const warningDetails = {
        futureBookingCount: 1,
        bookings: [
          {
            bookingCode: 'CS-20260921-ABCD',
            startTime: '2026-09-21T02:00:00.000Z',
            endTime: '2026-09-21T04:00:00.000Z',
          },
        ],
      };

      vi.mocked(roomRepository.updateWithRelations).mockRejectedValueOnce(
        new AppError(
          'ROOM_HAS_FUTURE_BOOKINGS',
          'Phòng có booking sắp tới; các booking phải được xử lý thủ công',
          409,
          warningDetails,
        ),
      );

      const res = await request(app)
        .patch(`/api/v1/admin/rooms/${roomId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'MAINTENANCE' });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('ROOM_HAS_FUTURE_BOOKINGS');
      expect(res.body.details).toEqual(warningDetails);
    });
  });
});
