import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@/auth/auth.guard';
import { TABLES_APPLICATION, TablesApplication } from '@/tables/tables-service.port';
import { DatabaseOverview } from '@/tables/tables.types';

@UseGuards(AuthGuard)
@Controller('projects/:projectId/overview')
export class OverviewController {
  constructor(@Inject(TABLES_APPLICATION) private readonly tables: TablesApplication) {}

  @Get()
  get(): Promise<DatabaseOverview> {
    return this.tables.overview();
  }
}
