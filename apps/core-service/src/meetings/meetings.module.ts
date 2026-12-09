import { Module } from '@nestjs/common';
import { MailService } from '@albarakah/nest-common';
import { Alerts } from '../notifications/alerts.js';
import { StorageModule } from '../storage/storage.module.js';
import { ChatController } from './chat.controller.js';
import { GoogleCalendar } from './google-calendar.js';
import { MeetingsController } from './meetings.controller.js';
import { MeetingsService } from './meetings.service.js';
import { ShareController } from './share.controller.js';

/** Scheduled video calls (Google Meet), patient-doctor chat, the note taker's draft and the QR share page. */
@Module({
  imports: [StorageModule],
  controllers: [MeetingsController, ChatController, ShareController],
  providers: [GoogleCalendar, MeetingsService, Alerts, MailService],
  exports: [MeetingsService, Alerts, GoogleCalendar],
})
export class MeetingsModule {}
