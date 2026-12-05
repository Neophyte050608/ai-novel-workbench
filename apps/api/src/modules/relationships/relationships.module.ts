import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { RelationshipsController } from './relationships.controller';
import { RelationshipsService } from './relationships.service';
import { CharactersModule } from '../characters/characters.module';

@Module({
  imports: [PrismaModule, CharactersModule],
  controllers: [RelationshipsController],
  providers: [RelationshipsService],
  exports: [RelationshipsService],
})
export class RelationshipsModule {}
