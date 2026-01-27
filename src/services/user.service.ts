import { Prisma, UserRole } from "@prisma/client";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import bcrypt from "bcrypt";

export interface UserHierarchy {
  user: any;
  directSubordinates: any[];
  allSubordinates: any[];
}

export class UserService {
  // Transform Prisma role enum to frontend format
  private transformRole(role: UserRole): "CEO" | "Manager" | "Employee" {
    switch (role) {
      case UserRole.CEO:
        return "CEO";
      case UserRole.MANAGER:
        return "Manager";
      case UserRole.EMPLOYEE:
        return "Employee";
      default:
        return role as "CEO" | "Manager" | "Employee";
    }
  }

  // Transform user object to match frontend expectations
  private transformUser(user: any): any {
    if (!user) return user;
    return {
      ...user,
      role: this.transformRole(user.role),
    };
  }

  // Transform array of users
  private transformUsers(users: any[]): any[] {
    return users.map((user) => this.transformUser(user));
  }

  async getDirectSubordinates(
    userId: string,
    workspaceId: string
  ): Promise<any[]> {
    try {
      const subordinates = await prisma.user.findMany({
        where: {
          managerId: userId,
          workspaceId: workspaceId,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { name: "asc" },
      });

      logger.info(
        `Retrieved ${subordinates.length} direct subordinates for user: ${userId} in workspace: ${workspaceId}`
      );
      return this.transformUsers(subordinates);
    } catch (error) {
      logger.error("Error getting direct subordinates:", error);
      throw error;
    }
  }

  async getAllSubordinates(
    userId: string,
    workspaceId: string
  ): Promise<any[]> {
    try {
      // Recursive function to get all subordinates
      const getAllSubordinatesRecursive = async (
        managerId: string
      ): Promise<any[]> => {
        const directSubordinates = await prisma.user.findMany({
          where: {
            managerId,
            workspaceId: workspaceId,
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            workspaceId: true,
            managerId: true,
            requiresPasswordChange: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { name: "asc" },
        });

        let allSubordinates: any[] = [...directSubordinates];

        for (const subordinate of directSubordinates) {
          const nestedSubordinates = await getAllSubordinatesRecursive(
            subordinate.id
          );
          allSubordinates = [...allSubordinates, ...nestedSubordinates];
        }

        return allSubordinates;
      };

      const allSubordinates = await getAllSubordinatesRecursive(userId);

      logger.info(
        `Retrieved ${allSubordinates.length} total subordinates for user: ${userId} in workspace: ${workspaceId}`
      );
      return this.transformUsers(allSubordinates);
    } catch (error) {
      logger.error("Error getting all subordinates:", error);
      throw error;
    }
  }

  async getUserHierarchy(
    userId: string,
    workspaceId: string
  ): Promise<UserHierarchy> {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (user.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      const directSubordinates = await this.getDirectSubordinates(
        userId,
        workspaceId
      );
      const allSubordinates = await this.getAllSubordinates(
        userId,
        workspaceId
      );

      const hierarchy: UserHierarchy = {
        user: this.transformUser(user),
        directSubordinates,
        allSubordinates,
      };

      logger.info(
        `Retrieved hierarchy for user: ${userId} in workspace: ${workspaceId}`
      );
      return hierarchy;
    } catch (error) {
      logger.error("Error getting user hierarchy:", error);
      throw error;
    }
  }

  async getUserById(userId: string, workspaceId: string): Promise<any> {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (user.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      return this.transformUser(user);
    } catch (error) {
      logger.error("Error getting user by ID:", error);
      throw error;
    }
  }

  async getAllUsers(workspaceId: string): Promise<any[]> {
    try {
      const users = await prisma.user.findMany({
        where: { workspaceId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
          manager: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: [{ role: "asc" }, { name: "asc" }],
      });

      logger.info(
        `Retrieved ${users.length} users for workspace: ${workspaceId}`
      );
      // Transform users and nested manager objects
      return users.map((user) => ({
        ...this.transformUser(user),
        manager: user.manager ? this.transformUser(user.manager) : undefined,
      }));
    } catch (error) {
      logger.error("Error getting all users:", error);
      throw error;
    }
  }

  async createUser(
    userData: {
      name: string;
      email: string;
      password: string;
      role: UserRole;
      managerId?: string;
      canCreateProjects?: boolean;
      canAssignTasks?: boolean;
      canViewAllAttendance?: boolean;
    },
    workspaceId: string,
    createdBy: string
  ): Promise<any> {
    try {
      // Verify the creator has permission
      const creator = await prisma.user.findUnique({
        where: { id: createdBy },
      });

      if (!creator) {
        throw createError("Creator not found", 404);
      }

      if (creator.workspaceId !== workspaceId) {
        throw createError("Creator does not belong to this workspace", 403);
      }

      // CEOs can create any role, Managers can only create Employees
      if (
        creator.role === UserRole.MANAGER &&
        userData.role !== UserRole.EMPLOYEE
      ) {
        throw createError("Managers can only create Employee accounts", 403);
      }

      // If creating a Manager or Employee, verify the manager exists and belongs to the workspace
      if (userData.role !== UserRole.CEO && userData.managerId) {
        const manager = await prisma.user.findUnique({
          where: { id: userData.managerId },
        });

        if (!manager) {
          throw createError("Manager not found", 404);
        }

        if (manager.workspaceId !== workspaceId) {
          throw createError("Manager does not belong to this workspace", 403);
        }

        // For Managers creating users, verify they can assign to the specified manager
        if (creator.role === UserRole.MANAGER) {
          const creatorSubordinates = await this.getDirectSubordinates(
            createdBy,
            workspaceId
          );
          const canAssignToManager =
            creatorSubordinates.some((sub) => sub.id === userData.managerId) ||
            userData.managerId === createdBy;

          if (!canAssignToManager) {
            throw createError(
              "You can only assign users to your subordinates or yourself",
              403
            );
          }
        }
      }

      // Hash password
      const salt = await bcrypt.genSalt(12);
      const hashedPassword = await bcrypt.hash(userData.password, salt);

      const user = await prisma.user.create({
        data: {
          name: userData.name,
          email: userData.email.toLowerCase().trim(),
          password: hashedPassword,
          role: userData.role,
          managerId: userData.managerId,
          workspaceId,
          canCreateProjects: userData.canCreateProjects || false,
          canAssignTasks: userData.canAssignTasks || false,
          // Only CEO can grant view-all-attendance permission
          canViewAllAttendance:
            creator.role === UserRole.CEO
              ? userData.canViewAllAttendance || false
              : false,
          requiresPasswordChange: true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          canCreateProjects: true,
          canAssignTasks: true,
          canViewAllAttendance: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      logger.info(`Created user: ${user.email} in workspace: ${workspaceId}`);
      return user;
    } catch (error) {
      logger.error("Error creating user:", error);
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
          throw createError(
            "User with this email already exists in this workspace",
            400
          );
        }
      }
      throw error;
    }
  }

  async updateUser(
    userId: string,
    updateData: {
      name?: string;
      email?: string;
      role?: UserRole;
      managerId?: string;
    },
    workspaceId: string
  ): Promise<any> {
    try {
      // Verify user exists and belongs to workspace
      const existingUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!existingUser) {
        throw createError("User not found", 404);
      }

      if (existingUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Ensure role is a valid UserRole enum if present
      let updateDataFixed = { ...updateData };
      if (updateDataFixed.role && typeof updateDataFixed.role === "string") {
        // Convert to enum value if needed
        if (
          Object.values(UserRole).includes(updateDataFixed.role as UserRole)
        ) {
          updateDataFixed.role = updateDataFixed.role as UserRole;
        } else if (updateDataFixed.role) {
          // Try to match case-insensitively
          const found = Object.values(UserRole).find(
            (r) =>
              updateDataFixed.role &&
              r.toLowerCase() === updateDataFixed.role.toLowerCase()
          );
          if (found) updateDataFixed.role = found;
        }
      }
      const user = await prisma.user.update({
        where: { id: userId },
        data: updateDataFixed,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
          manager: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      });

      logger.info(`Updated user: ${userId} in workspace: ${workspaceId}`);
      return user;
    } catch (error) {
      logger.error("Error updating user:", error);
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
          throw createError(
            "User with this email already exists in this workspace",
            400
          );
        }
      }
      throw error;
    }
  }

  async deleteUser(userId: string, workspaceId: string): Promise<void> {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      if (user.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Check if user has subordinates
      const hasSubordinates = await prisma.user.findFirst({
        where: {
          managerId: userId,
          workspaceId,
        },
      });

      if (hasSubordinates) {
        throw createError(
          "Cannot delete user with subordinates. Reassign subordinates first.",
          400
        );
      }

      // Check if user has assigned tasks
      const hasTasks = await prisma.task.findFirst({
        where: {
          workspaceId,
          OR: [
            {
              assignees: {
                some: {
                  userId: userId,
                },
              },
            },
            { createdById: userId },
          ],
        },
      });

      if (hasTasks) {
        throw createError(
          "Cannot delete user with assigned tasks. Reassign tasks first.",
          400
        );
      }

      await prisma.user.delete({
        where: { id: userId },
      });

      logger.info(`Deleted user: ${userId} from workspace: ${workspaceId}`);
    } catch (error) {
      logger.error("Error deleting user:", error);
      throw error;
    }
  }

  async getUsersByRole(role: UserRole, workspaceId: string): Promise<any[]> {
    try {
      const users = await prisma.user.findMany({
        where: { role, workspaceId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
          manager: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: { name: "asc" },
      });

      logger.info(
        `Retrieved ${users.length} users with role: ${role} in workspace: ${workspaceId}`
      );
      return users;
    } catch (error) {
      logger.error("Error getting users by role:", error);
      throw error;
    }
  }

  async getAvailableManagers(
    workspaceId: string,
    excludeUserId?: string,
    currentUserId?: string
  ): Promise<any[]> {
    try {
      let managers: any[] = [];

      if (currentUserId) {
        const currentUser = await prisma.user.findUnique({
          where: { id: currentUserId },
        });

        if (!currentUser) {
          throw createError("Current user not found", 404);
        }

        if (currentUser.role === UserRole.CEO) {
          const where: Prisma.UserWhereInput = {
            workspaceId,
            role: { in: [UserRole.CEO, UserRole.MANAGER] },
          };
          if (excludeUserId) {
            where.id = { not: excludeUserId };
          }

          managers = await prisma.user.findMany({
            where,
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              workspaceId: true,
              managerId: true,
              requiresPasswordChange: true,
              createdAt: true,
              updatedAt: true,
            },
            orderBy: [{ role: "asc" }, { name: "asc" }],
          });

          // Add CEO if not in list
          if (!managers.some((m) => m.id === currentUser.id)) {
            managers.unshift({
              id: currentUser.id,
              name: currentUser.name,
              email: currentUser.email,
              role: currentUser.role,
              workspaceId: currentUser.workspaceId,
              managerId: currentUser.managerId,
              requiresPasswordChange: currentUser.requiresPasswordChange,
              createdAt: currentUser.createdAt,
              updatedAt: currentUser.updatedAt,
            });
          }
        } else if (currentUser.role === UserRole.MANAGER) {
          // Managers can assign to themselves or their direct subordinates
          const where: Prisma.UserWhereInput = {
            workspaceId,
            OR: [{ id: currentUserId }, { managerId: currentUserId }],
          };
          if (excludeUserId) {
            where.id = { not: excludeUserId };
          }

          managers = await prisma.user.findMany({
            where,
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              workspaceId: true,
              managerId: true,
              requiresPasswordChange: true,
              createdAt: true,
              updatedAt: true,
            },
            orderBy: [{ role: "asc" }, { name: "asc" }],
          });

          // Add manager if not in list
          if (!managers.some((m) => m.id === currentUser.id)) {
            managers.unshift({
              id: currentUser.id,
              name: currentUser.name,
              email: currentUser.email,
              role: currentUser.role,
              workspaceId: currentUser.workspaceId,
              managerId: currentUser.managerId,
              requiresPasswordChange: currentUser.requiresPasswordChange,
              createdAt: currentUser.createdAt,
              updatedAt: currentUser.updatedAt,
            });
          }
        } else {
          return [];
        }
      } else {
        // Fallback: get all CEOs and Managers
        const where: Prisma.UserWhereInput = {
          workspaceId,
          role: { in: [UserRole.CEO, UserRole.MANAGER] },
        };
        if (excludeUserId) {
          where.id = { not: excludeUserId };
        }

        managers = await prisma.user.findMany({
          where,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            workspaceId: true,
            managerId: true,
            requiresPasswordChange: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: [{ role: "asc" }, { name: "asc" }],
        });
      }

      return managers;
    } catch (error) {
      logger.error("Error in getAvailableManagers:", error);
      throw error;
    }
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      if (user.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Verify current password
      const isCurrentPasswordValid = await bcrypt.compare(
        currentPassword,
        user.password
      );

      if (!isCurrentPasswordValid) {
        throw createError("Current password is incorrect", 400);
      }

      // Hash new password
      const salt = await bcrypt.genSalt(12);
      const hashedPassword = await bcrypt.hash(newPassword, salt);

      // Update password and set requiresPasswordChange to false
      const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: {
          password: hashedPassword,
          requiresPasswordChange: false,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      logger.info(
        `Password changed for user: ${userId} in workspace: ${workspaceId}`
      );
      return updatedUser;
    } catch (error) {
      logger.error("Error changing password:", error);
      throw error;
    }
  }
}

export const userService = new UserService();
export default userService;
