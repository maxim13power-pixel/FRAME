// backend/src/projects/projects.controller.ts
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  Query,
  UseGuards,
  ParseIntPipe,
  Req,
} from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { ProjectDeletionService } from './project-deletion.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { CopyEstimateDto } from './dto/copy-estimate.dto'; // ⭐ №286
import { CopyProjectDto } from './dto/copy-project.dto'; // ⭐ №307
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ObjectAccessGuard } from '../auth/object-access.guard';
import { RateLimitCreates } from '../common/rate-limit/create-rate-limit.decorator'; // ⭐ №470

@Controller('projects')
@UseGuards(JwtAuthGuard, ObjectAccessGuard)
// ⭐ Guard проверяет доступ по params.objectId для GET /object/:objectId.
// Для /projects/:id (params.id = projectId) guard пропускает (нет objectId),
// проверка остаётся в ProjectsService.findOne/update/remove.
// TODO: добавить резолв projectId→objectId в guard для полной централизации.
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly deletion: ProjectDeletionService,
  ) {}

  @Post()
  @RateLimitCreates()
  create(@Body() createProjectDto: CreateProjectDto, @Req() req) {
    return this.projectsService.create(createProjectDto, req.user.userId);
  }

  /**
   * ⭐ №286: проекты, из которых можно скопировать смету при создании нового.
   * ВАЖНО: объявлен ДО `@Get(':id')`, иначе «available» уйдёт в ParseIntPipe.
   */
  @Get('available')
  listAvailable(@Req() req) {
    return this.projectsService.listAvailableForCopy(req.user.userId);
  }

  /** ⭐ №286: скопировать смету другого проекта в этот (только в пустой). */
  @Post(':id/copy-estimate')
  copyEstimate(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CopyEstimateDto,
    @Req() req,
  ) {
    return this.projectsService.copyEstimate(id, dto, req.user.userId);
  }

  /** ⭐ №307: копия проекта — как «Копировать объект», только внутри одного объекта. */
  @Post(':id/copy')
  @RateLimitCreates()
  copy(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CopyProjectDto,
    @Req() req,
  ) {
    return this.projectsService.copyProject(id, dto, req.user.userId);
  }

  @Get('object/:objectId')
  findAllByObject(
    @Param('objectId', ParseIntPipe) objectId: number,
    @Req() req,
    // ⭐ №172: includeHidden=1 — вернуть проекты даже если объект в личном архиве
    // (нужно карточке бригады: там выбор проекта ограничен объектом бригады).
    @Query('includeHidden') includeHidden?: string,
  ) {
    return this.projectsService.findAllByObject(
      objectId,
      req.user.userId,
      includeHidden === '1' || includeHidden === 'true',
    );
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req) {
    return this.projectsService.findOne(id, req.user.userId);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: Partial<CreateProjectDto>,
    @Req() req,
  ) {
    return this.projectsService.update(id, dto, req.user.userId);
  }

  /**
   * ⭐ №299: удаление проекта окончательно и СРАЗУ (как у объектов).
   * Только администратор объекта; участники получают личные копии проекта без фото.
   */
  @Delete(':id')
  purgeNow(@Param('id', ParseIntPipe) id: number, @Req() req) {
    return this.deletion.purgeNow(id, req.user.userId);
  }

  /** ⭐ №249: удаление проекта через 30 дней (только админ объекта). */
  @Post(':id/deletion')
  scheduleDeletion(@Param('id', ParseIntPipe) id: number, @Req() req) {
    return this.deletion.schedule(id, req.user.userId);
  }

  /** ⭐ №249: отменить запланированное удаление проекта. */
  @Delete(':id/deletion')
  cancelDeletion(@Param('id', ParseIntPipe) id: number, @Req() req) {
    return this.deletion.cancel(id, req.user.userId);
  }
}
