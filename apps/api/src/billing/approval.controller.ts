import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import {
    approvalThresholdSchema,
    approveOrderSchema,
    billingPreviewSchema,
    requestApprovalSchema,
    type ApprovalThresholdInput,
    type ApproveOrderInput,
} from './approval.schemas.js';
import { ApprovalService } from './approval.service.js';
import { z } from 'zod';

@Controller('staff/billing')
export class ApprovalController {
    constructor(private readonly approvals: ApprovalService) {}

    @Get('approval-threshold')
    @Can(StaffPolicy, 'admin')
    threshold(@CurrentUser() actor: StaffPrincipal) {
        return this.approvals.getThreshold(actor);
    }

    @Put('approval-threshold')
    @Can(StaffPolicy, 'admin')
    setThreshold(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: approvalThresholdSchema })
        input: ApprovalThresholdInput,
    ) {
        return this.approvals.setThreshold(actor, input);
    }

    @Post('orders/:id/request-approval')
    @Can(StaffPolicy, 'staff')
    requestApproval(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: requestApprovalSchema }) input: z.infer<typeof requestApprovalSchema>,
    ) {
        return this.approvals.requestApproval(actor, id, input?.reason);
    }

    @Get('orders/:id/approval')
    @Can(StaffPolicy, 'staff')
    previewApproval(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string) {
        return this.approvals.previewApproval(actor, id);
    }

    @Post('orders/:id/bill-preview')
    @Can(StaffPolicy, 'staff')
    billPreview(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: billingPreviewSchema }) input: z.infer<typeof billingPreviewSchema>,
    ) {
        return this.approvals.billPreview(actor, id, input.discount);
    }

    @Get('orders/:id/bill-preview')
    @Can(StaffPolicy, 'staff')
    baseBillPreview(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string) {
        return this.approvals.billPreview(actor, id);
    }

    @Post('orders/:id/approve')
    @Can(StaffPolicy, 'admin')
    approveOrder(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: approveOrderSchema })
        input: ApproveOrderInput,
    ) {
        return this.approvals.approveOrder(actor, id, input);
    }
}
