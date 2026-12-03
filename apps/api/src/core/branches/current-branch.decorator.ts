import { createParamDecorator, ExecutionContext } from "@nestjs/common";

export interface BranchContext {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  city: string;
}

export const CurrentBranch = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): BranchContext => {
    const request = ctx.switchToHttp().getRequest<{ branch: BranchContext }>();
    return request.branch;
  },
);
