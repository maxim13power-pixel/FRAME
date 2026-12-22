// backend/src/access/access.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AccessRole, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LimitsService } from '../billing/limits.service'; // ⭐ №408: лимиты участников
import { assertAccessActive, findLiveAccess } from '../auth/access-scope'; // ⭐ №193 (A₂ F1)
import { AuditService } from '../audit/audit.service'; // ⭐ №131
import { AddAccessDto } from './dto/add-access.dto';
import { UpdateAccessDto } from './dto/update-access.dto';
import { buildSnapshotPayload } from '../snapshots/snapshot-payload'; // ⭐ №194 (F1 шаг 2)

@Injectable()
export class AccessService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService, // ⭐ №131
    // ⭐ №408: лимиты участников по тарифу (опционально — тесты без биллинга)
    @Optional() private readonly limits?: LimitsService,
  ) {}

  // ⭐ Хелпер: получить запись доступа юзера к объекту (или кинуть 403)
  // Детерминированный резолв: объектный контекст → только общая запись (projectId: null).
  // ⭐ №193 (A₂ F1): отозванный доступ живых данных не читает — ни участников, ни объект.
  private async getMyAccess(objectId: number, userId: number) {
    const access = await findLiveAccess(this.prisma, {
      userId,
      objectId,
      projectId: null,
    });
    if (!access) {
      throw new NotFoundException('Объект не найден');
    }
    assertAccessActive(access);
    return access;
  }

  // ⭐ №207: управлять командой может ТОЛЬКО администратор объекта (CUSTOMER, projectId = null).
  // «Прораб-менеджер» упразднён: прорабу команда не нужна, а право создавать
  // проекты он получает отдельным флагом canCreateProjects (или по заявке №178).
  // Отозванный участник сюда не доходит — отзыв режется в getMyAccess (№193).
  private async assertManager(objectId: number, userId: number) {
    const my = await this.getMyAccess(objectId, userId);
    if (my.role !== AccessRole.CUSTOMER) {
      throw new ForbiddenException(
        'Управлять участниками может только администратор объекта',
      );
    }
    return my;
  }

  // ⭐ №182: делегировать можно только то, что есть у тебя.
  // Если цены скрыты у самого актора — он не может «открыть» их другому.
  private assertCanDelegatePrices(
    my: { hidePrices?: boolean },
    hidePrices?: boolean,
  ) {
    if (hidePrices === false && my.hidePrices) {
      throw new ForbiddenException(
        'У вас скрыты цены — вы не можете открыть их другому участнику',
      );
    }
  }

  // ⭐ Хелпер: найти пользователя, которому выдаём доступ (⭐ №304: только по userId)
  private async resolveUser(dto: AddAccessDto) {
    const user = await this.prisma.user.findUnique({ where: { id: dto.userId } });
    if (!user) throw new NotFoundException('Пользователь не найден');
    return user;
  }

  // 1. Список участников объекта (для модалки «Управление доступом»)
  async getAccessList(objectId: number, userId: number) {
    // ⭐ №207: единственная проверка — администратор объекта (команда только у него).
    // ⭐ №203 (F11): список содержит e-mail и телефоны участников — никому больше.
    await this.assertManager(objectId, userId);
    return this.prisma.objectAccess.findMany({
      where: { objectId },
      include: {
        user: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * ⭐ №350: люди из команды всех моих объектов — чтобы добавлять их напрямую,
   * без пересылки ссылок. Возвращает всех, у кого есть активный доступ к объектам,
   * где я администратор (CUSTOMER), с пометкой «уже в этом объекте».
   * ⭐ №352: с `projectId` — проверяем «уже видит этот проект» (объектный доступ или
   * доступ именно к этому проекту) и отдаём только проектные записи для «Изменить».
   */
  async getCandidates(
    objectId: number,
    actorUserId: number,
    projectId?: number,
  ) {
    await this.assertManager(objectId, actorUserId);
    if (projectId != null) {
      const project = await this.prisma.project.findFirst({
        where: { id: projectId, objectId },
        select: { id: true },
      });
      if (!project) throw new NotFoundException('Проект не найден');
    }

    const myObjects = await this.prisma.objectAccess.findMany({
      where: {
        userId: actorUserId,
        projectId: null,
        role: AccessRole.CUSTOMER,
        revokedAt: null,
      },
      select: { objectId: true },
    });
    const objectIds = [
      ...new Set([objectId, ...myObjects.map((o) => o.objectId)]),
    ];

    const rows = await this.prisma.objectAccess.findMany({
      where: {
        objectId: { in: objectIds },
        revokedAt: null,
        userId: { not: actorUserId },
      },
      select: {
        id: true,
        userId: true,
        objectId: true,
        projectId: true,
        role: true,
        hidePrices: true,
        canCreateProjects: true,
        user: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
      orderBy: { userId: 'asc' },
    });

    const byUser = new Map<
      number,
      {
        userId: number;
        fullName: string | null;
        email: string | null;
        phone: string | null;
        objects: Set<number>;
        projects: Set<number>;
        inObject: boolean;
        objectWide: boolean;
        roleInObject: AccessRole | null;
        grantsInObject: {
          accessId: number;
          projectId: number | null;
          projectName: string | null;
          role: AccessRole;
          hidePrices: boolean;
          canCreateProjects: boolean;
        }[];
      }
    >();
    for (const row of rows) {
      const entry = byUser.get(row.userId) ?? {
        userId: row.userId,
        fullName: row.user.fullName,
        email: row.user.email,
        phone: row.user.phone,
        objects: new Set<number>(),
        projects: new Set<number>(),
        inObject: false,
        objectWide: false,
        roleInObject: null,
        grantsInObject: [],
      };
      entry.objects.add(row.objectId);
      if (row.projectId != null) entry.projects.add(row.projectId);
      if (row.objectId === objectId && row.projectId == null) {
        entry.objectWide = true;
      }
      // ⭐ №352: «уже имеет доступ» — либо на весь объект, либо именно к этому проекту
      const inScope =
        projectId == null
          ? row.objectId === objectId
          : row.objectId === objectId &&
            (row.projectId == null || row.projectId === projectId);
      if (inScope) {
        entry.inObject = true;
        if (entry.roleInObject == null) entry.roleInObject = row.role;
        if (projectId == null || row.projectId === projectId) {
          entry.grantsInObject.push({
            accessId: row.id,
            projectId: row.projectId,
            projectName: null,
            role: row.role,
            hidePrices: row.hidePrices,
            canCreateProjects: row.canCreateProjects,
          });
        }
      }
      byUser.set(row.userId, entry);
    }

    // ⭐ №351: названия проектов — чтобы в модалке «Изменить» было видно, к какому
    // проекту относится доступ
    const projectIds = [
      ...new Set(
        [...byUser.values()].flatMap((c) =>
          c.grantsInObject
            .map((g) => g.projectId)
            .filter((id): id is number => id != null),
        ),
      ),
    ];
    const projects =
      projectIds.length > 0
        ? await this.prisma.project.findMany({
            where: { id: { in: projectIds } },
            select: { id: true, name: true },
          })
        : [];
    const projectName = new Map(projects.map((p) => [p.id, p.name]));

    return [...byUser.values()]
      .map((c) => ({
        userId: c.userId,
        fullName: c.fullName,
        email: c.email,
        phone: c.phone,
        objectsCount: c.objects.size,
        projectsCount: c.projects.size,
        inObject: c.inObject,
        objectWide: c.objectWide,
        roleInObject: c.roleInObject,
        grantsInObject: c.grantsInObject.map((g) => ({
          ...g,
          projectName: g.projectId != null ? projectName.get(g.projectId) ?? null : null,
        })),
      }))
      .sort((a, b) =>
        (a.fullName || a.email || '').localeCompare(
          b.fullName || b.email || '',
          'ru',
        ),
      );
  }

  // 2. Пригласить пользователя (ТЗ 3.5)
  // ⭐ №207: приглашает только администратор объекта. Устаревшая отозванная запись
  // переиспользуется (без дубля), но настройки берутся из формы приглашения:
  // скрытие цен фиксируется при приглашении и потом не меняется.
  async addAccess(objectId: number, dto: AddAccessDto, actorUserId: number) {
    const myAccess = await this.assertManager(objectId, actorUserId);

    // ⭐ №182: нельзя открыть другому цены, которые скрыты у тебя самого
    this.assertCanDelegatePrices(myAccess, dto.hidePrices);

    // Найти приглашаемого юзера
    const invitedUser = await this.resolveUser(dto);

    // ⭐ Нельзя пригласить самого себя
    if (invitedUser.id === actorUserId) {
      throw new BadRequestException('Нельзя пригласить самого себя');
    }

    const projectId = dto.projectId ?? null;
    // ⭐ №341: «Администратор объекта» — только для доступа на весь объект
    if (projectId != null && dto.role === AccessRole.CUSTOMER) {
      throw new BadRequestException(
        'Роль «Администратор объекта» — только для доступа на весь объект',
      );
    }
    // ⭐ №341: если объект уже открыт целиком, доступ в проект не нужен
    if (projectId != null) {
      const objectWide = await this.prisma.objectAccess.findFirst({
        where: {
          userId: invitedUser.id,
          objectId,
          projectId: null,
          revokedAt: null,
        },
      });
      if (objectWide) {
        throw new ConflictException(
          'Уже есть доступ ко всему объекту — отдельный доступ к проекту не нужен',
        );
      }
    }
    // ⭐ №207: право создавать проекты имеет смысл только для объектной записи
    // и только для прораба — администратору объекта оно не нужно (и так может).
    const canCreateProjects =
      projectId == null && dto.role === AccessRole.FOREMAN
        ? !!dto.canCreateProjects
        : false;
    // ⭐ Уникальность держит частичный индекс (COALESCE(projectId,0)) — ищем вручную,
    // чтобы NULL-safe вернуть отозванного, а не ловить P2002.
    const existing = await this.prisma.objectAccess.findFirst({
      where: { userId: invitedUser.id, objectId, projectId },
    });

    if (existing) {
      if (!existing.revokedAt) {
        // ⭐ №470: сначала отвечаем «доступ уже есть», а не «лимит достигнут»:
        // повторное приглашение существующего участника не должно упираться в лимит.
        throw new ConflictException(
          'У этого пользователя уже есть доступ к объекту',
        );
      }
    }

    // ⭐ №408: лимит участников — по тарифу аккаунта-владельца объекта.
    // Раздельно: пишущие (CUSTOMER/FOREMAN) и наблюдатели (VIEWER).
    if (this.limits) {
      const owner = await this.prisma.objectAccess.findFirst({
        where: { objectId, role: AccessRole.CUSTOMER, revokedAt: null },
        select: { userId: true },
        orderBy: { id: 'asc' },
      });
      const accountId = owner?.userId ?? actorUserId;
      await this.limits.assert(
        accountId,
        dto.role === AccessRole.VIEWER ? 'viewers' : 'writers',
      );
    }

    if (existing) {
      const restored = await this.prisma.objectAccess.update({
        where: { id: existing.id },
        data: {
          revokedAt: null,
          revokedById: null,
          isHidden: false,
          role: dto.role,
          canCreateProjects,
          hidePrices: dto.hidePrices ?? false,
          invitedBy: actorUserId,
        },
        include: {
          user: {
            select: { id: true, fullName: true, email: true, phone: true },
          },
        },
      });
      await this.audit.log(
        actorUserId,
        'object_access',
        objectId,
        'restore',
        { userId: invitedUser.id, revokedAt: existing.revokedAt },
        {
          userId: invitedUser.id,
          role: dto.role,
          canCreateProjects: restored.canCreateProjects,
          hidePrices: restored.hidePrices,
        },
      );
      // ⭐ №453: восстановленный объектный доступ тоже поглощает проектные
      if (projectId == null) {
        await this.mergeProjectGrantsToObject(
          objectId,
          invitedUser.id,
          actorUserId,
        );
      }
      return restored;
    }

    const created = await this.prisma.objectAccess.create({
      data: {
        userId: invitedUser.id,
        objectId,
        projectId, // null = весь объект
        role: dto.role,
        canCreateProjects,
        hidePrices: dto.hidePrices ?? false,
        invitedBy: actorUserId,
      },
      include: {
        user: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
    });
    // ⭐ №131: журнал выдачи доступа
    await this.audit.log(
      actorUserId,
      'object_access',
      objectId,
      'create',
      undefined,
      { userId: invitedUser.id, role: dto.role, canCreateProjects: created.canCreateProjects, hidePrices: created.hidePrices },
    );
    // ⭐ №341: объектный доступ поглощает проектные — они больше не нужны
    if (projectId == null) {
      await this.mergeProjectGrantsToObject(
        objectId,
        invitedUser.id,
        actorUserId,
      );
    }
    return created;
  }

  /**
   * ⭐ №341: удалить проектные доступы человека, когда у него появился объектный
   * (правило «объект поглощает проекты», иначе список растёт бесконечно).
   */
  private async mergeProjectGrantsToObject(
    objectId: number,
    userId: number,
    actorUserId: number,
  ) {
    const projectGrants = await this.prisma.objectAccess.findMany({
      where: { objectId, userId, projectId: { not: null }, revokedAt: null },
      select: { id: true, projectId: true, role: true },
    });
    if (projectGrants.length === 0) return;
    await this.prisma.objectAccess.deleteMany({
      where: { id: { in: projectGrants.map((g) => g.id) } },
    });
    await this.audit.log(
      actorUserId,
      'object_access',
      objectId,
      'merge_to_object',
      { grants: projectGrants },
      { userId, merged: projectGrants.length },
    );
  }
  // 3. Сменить роль участника / право создавать проекты / видимость цен.
  // ⭐ №351: видимость цен тоже меняется — администратор объекта может всё.
  async updateAccess(
    objectId: number,
    accessId: number,
    dto: UpdateAccessDto,
    actorUserId: number,
  ) {
    const myAccess = await this.assertManager(objectId, actorUserId);

    const target = await this.prisma.objectAccess.findFirst({
      where: { id: accessId, objectId },
    });
    if (!target) {
      throw new NotFoundException('Запись доступа не найдена');
    }
    if (target.userId === actorUserId) {
      throw new BadRequestException('Нельзя менять собственный доступ');
    }
    if (target.revokedAt) {
      throw new BadRequestException(
        'Доступ отозван — пригласите участника заново, чтобы изменить роль',
      );
    }

    const nextRole = dto.role ?? target.role;
    // ⭐ №351: видимость цен — как при приглашении: нельзя открыть другому цены,
    // которые скрыты у тебя самого (№182)
    const nextHidePrices = dto.hidePrices ?? target.hidePrices;
    if (nextHidePrices !== target.hidePrices) {
      this.assertCanDelegatePrices(myAccess, nextHidePrices);
    }
    // ⭐ №341: «Администратор объекта» — только для доступа на весь объект
    if (target.projectId != null && nextRole === AccessRole.CUSTOMER) {
      throw new BadRequestException(
        'Роль «Администратор объекта» — только для доступа на весь объект',
      );
    }
    // ⭐ №207: право создавать проекты — только у прораба с объектным доступом.
    // Роль администратора объекта имеет это право по определению.
    const nextCanCreateProjects =
      (dto.canCreateProjects ?? target.canCreateProjects) &&
      nextRole === AccessRole.FOREMAN &&
      target.projectId == null;

    // ⭐ №181: последнего администратора объекта нельзя понизить (инвариант «≥1 администратор»).
    // Раньше проверка стояла только на отзыве и удалении доступа — понижение роли её обходило.
    // ⭐ №181/№376: последнего администратора нельзя понизить; проверка и запись —
    // под блокировкой объекта, чтобы параллельные PATCH/accept не оставили объект без CUSTOMER.
    const updated = await this.withObjectLock(objectId, async (tx) => {
      const fresh = await tx.objectAccess.findFirst({
        where: { id: accessId, objectId },
      });
      if (!fresh) {
        throw new NotFoundException('Запись доступа не найдена');
      }
      if (fresh.role === AccessRole.CUSTOMER && nextRole !== AccessRole.CUSTOMER) {
        await this.assertNotLastCustomer(objectId, fresh, tx);
      }
      return tx.objectAccess.update({
        where: { id: accessId },
        data: {
          role: nextRole,
          // ⭐ №351: цены можно менять; журнал ниже фиксирует и старые, и новые значения
          hidePrices: nextHidePrices,
          canCreateProjects: nextCanCreateProjects,
        },
        include: {
          user: {
            select: { id: true, fullName: true, email: true, phone: true },
          },
        },
      });
    });
    // ⭐ №131: журнал смены роли/прав
    await this.audit.log(
      actorUserId,
      'object_access',
      objectId,
      'update',
      {
        userId: target.userId,
        role: target.role,
        canCreateProjects: target.canCreateProjects,
        hidePrices: target.hidePrices,
      },
      {
        userId: target.userId,
        role: nextRole,
        canCreateProjects: nextCanCreateProjects,
        hidePrices: nextHidePrices,
      },
    );
    return updated;
  }

  // 4. ⭐ №207: УДАЛИТЬ участника — единственное действие вместо «отозвать / вернуть / удалить».
  // Порядок важен: сначала снимаем личные копии (шаблоны смет + справочник цен) и
  // неизменяемый «Снимок доступа» (№194) — наработка человека остаётся у него навсегда,
  // затем ЖЁСТКО удаляем все его записи доступа к объекту (объектную и проектные).
  // Восстановления нет: чтобы вернуть человека, его приглашают заново.
  async removeProjectParticipant(
    projectId: number,
    accessId: number,
    actorUserId: number,
  ) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { objectId: true },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    await this.assertManager(project.objectId, actorUserId);

    const target = await this.prisma.objectAccess.findFirst({
      where: { id: accessId, projectId, objectId: project.objectId },
    });
    if (!target) {
      throw new NotFoundException('Доступ к этому проекту не найден');
    }
    if (target.userId === actorUserId) {
      throw new BadRequestException('Нельзя удалить собственный доступ');
    }
    if (target.revokedAt) {
      throw new BadRequestException('Доступ уже отозван');
    }

    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const copies = await this.createSnapshot(tx, target, now);
      const hidePrices = target.hidePrices || target.role === AccessRole.VIEWER;
      const blind = await buildSnapshotPayload(tx, {
        objectId: target.objectId,
        projectId: target.projectId,
        hidePrices,
        takenAt: now,
      });
      let snapshots = 0;
      if (blind) {
        await tx.accessSnapshot.create({
          data: {
            userId: target.userId,
            objectId: target.objectId,
            accessId: target.id,
            objectName: blind.objectName,
            projectId: target.projectId,
            projectName: blind.projectName,
            role: target.role,
            hidePrices,
            takenAt: now,
            revokedBy: actorUserId,
            summary: blind.summary as unknown as Prisma.InputJsonValue,
            payload: blind.payload,
          },
        });
        snapshots = 1;
      }
      await tx.objectAccess.delete({ where: { id: target.id } });
      return {
        removed: 1,
        templates: copies.templates,
        catalogCopied: copies.catalogCopied,
        snapshots,
      };
    });

    await this.audit.log(
      actorUserId,
      'object_access',
      project.objectId,
      'delete',
      { userId: target.userId, role: target.role, projectId },
      { userId: target.userId, ...result },
    );
    return { success: true, ...result };
  }

  /**
   * ⭐ №341: удалить ОДНУ запись доступа (например, «убрать из проекта», оставив
   * остальные проекты). Если запись последняя — это обычное удаление участника
   * со снимками и копиями (семантика №207).
   */
  async removeGrant(objectId: number, accessId: number, actorUserId: number) {
    await this.assertManager(objectId, actorUserId);
    const target = await this.prisma.objectAccess.findFirst({
      where: { id: accessId, objectId },
    });
    if (!target) throw new NotFoundException('Запись доступа не найдена');
    if (target.userId === actorUserId) {
      throw new BadRequestException('Нельзя удалить собственный доступ');
    }
    const others = await this.prisma.objectAccess.count({
      where: {
        objectId,
        userId: target.userId,
        revokedAt: null,
        id: { not: target.id },
      },
    });
    if (others === 0) {
      // последняя живая запись — удаляем участника целиком (с копиями и снимком)
      return this.removeParticipant(objectId, accessId, actorUserId);
    }
    // ⭐ №376: объектный CUSTOMER — это админ; его удаление не должно оставить
    // объект без администратора (проверка под блокировкой объекта).
    await this.withObjectLock(objectId, async (tx) => {
      const fresh = await tx.objectAccess.findFirst({
        where: { id: target.id },
      });
      if (fresh) {
        await this.assertNotLastCustomer(objectId, fresh, tx);
        await tx.objectAccess.delete({ where: { id: fresh.id } });
      }
    });
    await this.audit.log(
      actorUserId,
      'object_access',
      objectId,
      'delete',
      { userId: target.userId, projectId: target.projectId, role: target.role },
      { userId: target.userId, scopeOnly: true },
    );
    return { success: true, removed: 1, scopeOnly: true };
  }

  async removeParticipant(
    objectId: number,
    accessId: number,
    actorUserId: number,
  ) {    await this.assertManager(objectId, actorUserId);

    const target = await this.prisma.objectAccess.findFirst({
      where: { id: accessId, objectId },
    });
    if (!target) {
      throw new NotFoundException('Запись доступа не найдена');
    }
    if (target.userId === actorUserId) {
      throw new BadRequestException('Нельзя удалить собственный доступ');
    }
    await this.assertNotLastCustomer(objectId, target);

    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      // ⭐ №376: блокируем объект и перепроверяем last-admin уже под блокировкой
      await tx.$queryRaw`SELECT id FROM "Object" WHERE id = ${objectId} FOR UPDATE`;
      const fresh = await tx.objectAccess.findFirst({
        where: { id: target.id },
      });
      if (fresh) await this.assertNotLastCustomer(objectId, fresh, tx);
      const grants = await tx.objectAccess.findMany({
        where: { objectId, userId: target.userId },
        orderBy: { createdAt: 'asc' },
      });
      // Если есть объектная запись — она покрывает все проекты, отдельные снимки
      // по проектам не нужны (иначе у человека появятся дубли шаблонов).
      const objectWide = grants.find((g) => g.projectId == null);
      const jobs = objectWide ? [objectWide] : grants;

      let templates = 0;
      let catalogCopied = false;
      let snapshots = 0;
      for (const grant of jobs) {
        const hidePrices = grant.hidePrices || grant.role === AccessRole.VIEWER;
        const copies = await this.createSnapshot(
          tx,
          { ...grant, hidePrices },
          now,
        );
        templates += copies.templates;
        catalogCopied = catalogCopied || copies.catalogCopied;

        const blind = await buildSnapshotPayload(tx, {
          objectId: grant.objectId,
          projectId: grant.projectId,
          hidePrices,
          takenAt: now,
        });
        if (!blind) continue;
        await tx.accessSnapshot.create({
          data: {
            userId: grant.userId,
            objectId: grant.objectId,
            accessId: grant.id,
            objectName: blind.objectName,
            projectId: grant.projectId,
            projectName: blind.projectName,
            role: grant.role,
            hidePrices,
            takenAt: now,
            revokedBy: actorUserId,
            summary: blind.summary as unknown as Prisma.InputJsonValue,
            payload: blind.payload,
          },
        });
        snapshots += 1;
      }

      await tx.objectAccess.deleteMany({
        where: { objectId, userId: target.userId },
      });
      return { templates, catalogCopied, snapshots, removed: grants.length };
    });

    // ⭐ №131: журнал удаления участника
    await this.audit.log(
      actorUserId,
      'object_access',
      objectId,
      'delete',
      {
        userId: target.userId,
        role: target.role,
        grants: result.removed,
      },
      { userId: target.userId, ...result },
    );
    return { success: true, ...result };
  }

  // ⭐ №376: единая сериализация операций, влияющих на «≥1 администратор»
  private async withObjectLock<T>(
    objectId: number,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Object" WHERE id = ${objectId} FOR UPDATE`;
      return fn(tx);
    });
  }

  // ⭐ №168: нельзя остаться без администратора объекта (инвариант И1)
  private async assertNotLastCustomer(
    objectId: number,
    target: { userId: number; role: AccessRole; projectId: number | null },
    tx?: Prisma.TransactionClient,
  ) {
    if (target.role !== AccessRole.CUSTOMER || target.projectId != null) return;
    const client = tx ?? this.prisma;
    const others = await client.objectAccess.count({
      where: {
        objectId,
        projectId: null,
        role: AccessRole.CUSTOMER,
        revokedAt: null,
        userId: { not: target.userId },
      },
    });
    if (others === 0) {
      throw new BadRequestException(
        'Это последний администратор объекта — сначала назначьте другого администратора',
      );
    }
  }

  // 7. ⭐ №168: «Мои доступы» — активные / архив / отозванные
  async listMine(userId: number) {
    const rows = await this.prisma.objectAccess.findMany({
      where: { userId },
      include: {
        object: { select: { id: true, name: true, address: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const projectIds = rows
      .map((r) => r.projectId)
      .filter((id): id is number => id != null);
    const projects = projectIds.length
      ? await this.prisma.project.findMany({
          where: { id: { in: projectIds } },
          select: { id: true, name: true },
        })
      : [];
    const projectNames = new Map(projects.map((p) => [p.id, p.name]));

    return rows.map((r) => ({
      id: r.id,
      objectId: r.objectId,
      objectName: r.object.name,
      objectAddress: r.object.address,
      projectId: r.projectId,
      projectName: r.projectId ? (projectNames.get(r.projectId) ?? null) : null,
      role: r.role,
      canCreateProjects: r.canCreateProjects,
      isHidden: r.isHidden,
      revokedAt: r.revokedAt,
      createdAt: r.createdAt,
    }));
  }

  // 8. ⭐ №168/№169: личный архив — скрыть/показать объект только у себя.
  // Архив — это свойство ОБЪЕКТА, а не отдельной записи: у одного участника их
  // может быть несколько (весь объект + точечные проекты), поэтому флаг пишем
  // во все его записи этого объекта. Иначе «в настройках архив, а в объектах нет».
  async setHidden(accessId: number, userId: number, isHidden: boolean) {
    const row = await this.prisma.objectAccess.findFirst({
      where: { id: accessId, userId },
      select: { id: true, objectId: true },
    });
    if (!row) {
      throw new NotFoundException('Запись доступа не найдена');
    }
    await this.prisma.objectAccess.updateMany({
      where: { userId, objectId: row.objectId },
      data: { isHidden },
    });
    // ⭐ №246: «Вернуть» из личного архива отменяет запланированное удаление,
    // если его назначал этот же пользователь.
    if (!isHidden) {
      await this.prisma.object.updateMany({
        where: { id: row.objectId, deleteRequestedBy: userId },
        data: { deleteRequestedAt: null, deleteAfter: null, deleteRequestedBy: null },
      });
    }
    return { success: true, isHidden, objectId: row.objectId };
  }

  /** dd.mm.yyyy без зависимости от локали сервера */
  private formatDateRu(d: Date): string {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}.${mm}.${d.getFullYear()}`;
  }

  /**
   * ⭐ №168: снимок данных проекта на момент отзыва.
   * Использует существующие шаблоны смет (№129): name/unit/quantity/unitPrice/
   * materialUnitPrice/priceItemId уже хранятся в EstimateTemplateItem.
   * Справочник цен объекта копируется в ЛИЧНЫЙ справочник участника,
   * чтобы закупочные цены не «исчезали» вместе с доступом.
   */
  private async createSnapshot(
    tx: Prisma.TransactionClient,
    access: {
      objectId: number;
      projectId: number | null;
      userId: number;
      hidePrices?: boolean;
    },
    now: Date,
  ) {
    // ⭐ №372 (P0): скрытому участнику личные копии создаём БЕЗ цен
    // (шаблоны и справочник — с нулевыми ценами), иначе отзыв доступа
    // превращался в способ узнать все суммы.
    const hideMoney = Boolean(access.hidePrices);
    const object = await tx.object.findUnique({
      where: { id: access.objectId },
      select: { id: true, name: true, catalogId: true },
    });
    if (!object) return { templates: 0, catalogCopied: false };

    const projects = await tx.project.findMany({
      where: {
        objectId: access.objectId,
        ...(access.projectId != null ? { id: access.projectId } : {}),
      },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });

    const stamp = this.formatDateRu(now);
    let templates = 0;
    for (const p of projects) {
      const materials = await tx.material.findMany({
        where: { projectId: p.id },
        orderBy: { id: 'asc' },
        select: {
          name: true,
          unit: true,
          specQuantity: true,
          unitPrice: true,
          materialUnitPrice: true,
          priceItemId: true,
          materialItemId: true,
        },
      });
      if (materials.length === 0) continue;
      await tx.estimateTemplate.create({
        data: {
          name: `${object.name} · ${p.name} — копия на ${stamp}`,
          ownerId: access.userId,
          items: {
            create: materials.map((m, idx) => ({
              name: m.name,
              unit: m.unit,
              quantity: m.specQuantity,
              unitPrice: hideMoney ? 0 : m.unitPrice,
              materialUnitPrice: hideMoney ? 0 : m.materialUnitPrice,
              priceItemId: m.priceItemId,
              materialItemId: m.materialItemId,
              sortOrder: idx,
            })),
          },
        },
      });
      templates += 1;
    }

    let catalogCopied = false;
    if (object.catalogId) {
      const catalog = await tx.priceCatalog.findUnique({
        where: { id: object.catalogId },
        include: { items: true },
      });
      if (catalog && catalog.items.length > 0) {
        await tx.priceCatalog.create({
          data: {
            name: `${catalog.name} — копия объекта «${object.name}» на ${stamp}`,
            ownerId: access.userId,
            items: {
              create: catalog.items.map((i) => ({
                name: i.name,
                article: i.article,
                unit: i.unit,
                price: hideMoney ? 0 : i.price,
                categoryId: i.categoryId,
                isActive: i.isActive,
                kind: i.kind,
                ownerId: access.userId,
              })),
            },
          },
        });
        catalogCopied = true;
      }
    }

    return { templates, catalogCopied };
  }
}

