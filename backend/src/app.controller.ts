import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { RoomService } from './game/room/room.service';
import { formatMemory, formatUptime } from './health';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly roomService: RoomService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  /** For health.html. Reports only what the server knows; nothing here lets a reader join a room. */
  @Get('health')
  getHealth() {
    const now = new Date();
    const uptime = process.uptime();
    return {
      status: 'ok',
      timestamp: now.toISOString(),
      uptime: formatUptime(uptime),
      uptimeSeconds: uptime,
      memory: formatMemory(process.memoryUsage()),
      environment: process.env.NODE_ENV ?? 'development',
      nodeVersion: process.version,
      platform: process.platform,
      game: {
        gameRooms: this.roomService.getGameRooms(),
        lastUpdate: now.toISOString(),
      },
    };
  }
}
