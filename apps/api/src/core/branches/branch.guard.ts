import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { BranchContext } from "./current-branch.decorator";

interface BranchRequest {
  user?: {
    id: string;
    tenantId: string;
    role: string;
    allBranches?: boolean;
  };
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  branch?: BranchContext;
}

@Injectable()
export class BranchGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<BranchRequest>();
    const user = request.user;
    if (!user) throw new UnauthorizedException("Usuario no autenticado");

    const rawHeader = request.headers["x-branch-id"];
    const headerBranchId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const queryBranchId =
      typeof request.query?.branchId === "string"
        ? request.query.branchId
        : undefined;
    const requestedBranchId = headerBranchId?.trim() || queryBranchId?.trim();

    if (user.allBranches) {
      const branch = requestedBranchId
        ? await this.prisma.branch.findFirst({
            where: {
              id: requestedBranchId,
              tenantId: user.tenantId,
              isActive: true,
            },
          })
        : await this.prisma.branch.findFirst({
            where: { tenantId: user.tenantId, isActive: true },
            orderBy: { createdAt: "asc" },
          });

      if (!branch) {
        throw new ForbiddenException("No tienes acceso a esta sede");
      }

      request.branch = {
        id: branch.id,
        tenantId: branch.tenantId,
        name: branch.name,
        code: branch.code,
        city: branch.city,
      };
      return true;
    }

    const assignment = requestedBranchId
      ? await this.prisma.userBranch.findFirst({
          where: {
            tenantId: user.tenantId,
            userId: user.id,
            branchId: requestedBranchId,
            branch: { isActive: true },
          },
          include: { branch: true },
        })
      : await this.prisma.userBranch.findFirst({
          where: {
            tenantId: user.tenantId,
            userId: user.id,
            branch: { isActive: true },
          },
          include: { branch: true },
          orderBy: { createdAt: "asc" },
        });

    if (!assignment) {
      throw new ForbiddenException("No tienes acceso a esta sede");
    }

    request.branch = {
      id: assignment.branch.id,
      tenantId: assignment.branch.tenantId,
      name: assignment.branch.name,
      code: assignment.branch.code,
      city: assignment.branch.city,
    };
    return true;
  }
}
