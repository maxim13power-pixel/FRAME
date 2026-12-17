// backend/src/users/users.service.spec.ts
// ⭐ №184: «Моя команда» показывает объекты и с доступом «только проект»,
// но членов команды — только по моим проектам (приватность контактов).
import { UsersService } from './users.service';

describe('UsersService.updateMyProfile (№215)', () => {
  const makeUsersService = () => {
    const prisma = {
      user: {
        update: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: 5,
            fullName: data.fullName ?? 'Старое имя',
            email: 'a@b.ru',
            phone: data.phone ?? null,
            role: 'FOREMAN',
          }),
        ),
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { service: new UsersService(prisma as any), prisma };
  };

  it('меняет имя и отдаёт форму login.user', async () => {
    const { service, prisma } = makeUsersService();

    const result = await service.updateMyProfile(5, { fullName: '  Марина  ' });

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { fullName: 'Марина' },
      select: { id: true, fullName: true, email: true, phone: true, role: true },
    });
    expect(result).toMatchObject({ id: 5, name: 'Марина', email: 'a@b.ru' });
  });

  it('пустой телефон очищает поле (null)', async () => {
    const { service, prisma } = makeUsersService();

    await service.updateMyProfile(5, { phone: '' });

    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ phone: null });
  });

  it('слишком короткое имя → 400, база не трогается', async () => {
    const { service, prisma } = makeUsersService();

    await expect(service.updateMyProfile(5, { fullName: ' А ' })).rejects.toThrow(
      /Имя минимум 2 символа/,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('пустая правка → 400', async () => {
    const { service } = makeUsersService();
    await expect(service.updateMyProfile(5, {})).rejects.toThrow(/Нечего сохранять/);
  });
});


describe('UsersService.getTeam — «Моя команда» (№184)', () => {
  const prisma = {
    objectAccess: { findMany: jest.fn() },
    project: { findMany: jest.fn() },
  };
  let service: UsersService;

  const obj = {
    id: 15,
    name: 'ЖК Северный парк',
    address: 'ул. Строителей, 2',
    isArchived: false,
    createdAt: new Date('2026-01-02'),
  };

  const member = (id: number, projectId: number | null, role = 'FOREMAN') => ({
    id,
    userId: 100 + id,
    objectId: 15,
    projectId,
    role,
    hidePrices: false,
    invitedBy: null,
    createdAt: new Date('2026-01-03'),
    user: { id: 100 + id, fullName: `User ${id}`, email: null, phone: null },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new UsersService(prisma as any);
  });

  it('доступ только к проекту ⇒ объект виден, scope = имя проекта', async () => {
    prisma.objectAccess.findMany
      .mockResolvedValueOnce([
        { id: 1, objectId: 15, projectId: 29, role: 'FOREMAN', object: obj },
      ])
      .mockResolvedValueOnce([member(1, 29), member(2, 29)]);
    prisma.project.findMany.mockResolvedValue([{ id: 29, name: 'Монолит' }]);

    const res: any = await service.getTeam(20);

    expect(res).toHaveLength(1);
    expect(res[0].scopes).toEqual(['Монолит']);
    expect(res[0].myRole).toBe('FOREMAN');
    // участники — только моего проекта (в моке оба из 29)
    expect(res[0].members).toHaveLength(2);
    // название проекта запрашивалось только по моим проектам
    expect(prisma.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [29] } } }),
    );
  });

  it('объектный доступ ⇒ scope «Весь объект»', async () => {
    prisma.objectAccess.findMany
      .mockResolvedValueOnce([
        { id: 1, objectId: 15, projectId: null, role: 'CUSTOMER', object: obj },
      ])
      .mockResolvedValueOnce([member(1, null, 'CUSTOMER')]);

    const res: any = await service.getTeam(18);

    expect(res[0].scopes).toEqual(['Весь объект']);
    expect(res[0].myRole).toBe('CUSTOMER');
    // проекты не запрашиваются, если проектных доступов нет
    expect(prisma.project.findMany).not.toHaveBeenCalled();
  });

  it('доступов нет ⇒ пустой список', async () => {
    prisma.objectAccess.findMany.mockResolvedValueOnce([]);

    await expect(service.getTeam(99)).resolves.toEqual([]);
  });
});

// ⭐ №364: удаление аккаунта не должно оставлять объект без администратора
describe('UsersService.deleteMe (№364)', () => {
  const makeService = (objects: unknown[]) => {
    const tx = {
      object: { deleteMany: jest.fn(), updateMany: jest.fn() },
      priceItem: { deleteMany: jest.fn() },
      priceCatalog: { deleteMany: jest.fn() },
      estimateTemplate: { deleteMany: jest.fn() },
      rental: { deleteMany: jest.fn() },
      objectAccess: { deleteMany: jest.fn() },
      // ⭐ №422: при удалении аккаунта отвязываем внешние входы
      oAuthAccount: { deleteMany: jest.fn() },
      report: { updateMany: jest.fn() },
      warehouseTransaction: { updateMany: jest.fn() },
      brigadeShift: { updateMany: jest.fn() },
      user: { update: jest.fn() },
    };
    const prisma = {
      object: { findMany: jest.fn().mockResolvedValue(objects) },
      $transaction: jest.fn(
        async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
      ),
    };
    return { service: new UsersService(prisma as never), prisma, tx };
  };

  const grant = (userId: number, role: string) => ({
    userId,
    projectId: null,
    role,
  });

  it('единственный админ объекта с другими участниками ⇒ 409, база не тронута', async () => {
    const { service, prisma } = makeService([
      {
        id: 1,
        name: 'Квартира',
        isDemo: false,
        accesses: [grant(5, 'CUSTOMER'), grant(9, 'VIEWER')],
      },
    ]);

    await expect(service.deleteMe(5)).rejects.toThrow(/Передайте админку/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('есть второй администратор ⇒ удаление проходит', async () => {
    const { service, tx } = makeService([
      {
        id: 1,
        name: 'Квартира',
        isDemo: false,
        accesses: [grant(5, 'CUSTOMER'), grant(9, 'CUSTOMER')],
      },
    ]);

    await service.deleteMe(5);

    expect(tx.user.update).toHaveBeenCalled();
    // ⭐ №422: внешние входы (Яндекс) отвязываются при удалении аккаунта
    expect(tx.oAuthAccount.deleteMany).toHaveBeenCalledWith({ where: { userId: 5 } });
  });

  it('личный демо-объект удаляется вместе с аккаунтом', async () => {
    const { service, tx } = makeService([
      {
        id: 7,
        name: 'Квартира-образец',
        isDemo: true,
        accesses: [grant(5, 'CUSTOMER')],
      },
    ]);

    await service.deleteMe(5);

    expect(tx.object.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [7] } },
    });
  });
});
