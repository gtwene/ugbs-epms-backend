const roleService = require("../services/roleService");

async function createRole(req, res) {
  try {
    const role = await roleService.createRole(req.body);
    res.status(201).json(role);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listRoles(req, res) {
  try {
    const roles = await roleService.listRoles();
    res.json(roles);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getRole(req, res) {
  try {
    const role = await roleService.getRoleById(req.params.id);
    res.json(role);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function updateRole(req, res) {
  try {
    const role = await roleService.updateRole(req.params.id, req.body);
    res.json(role);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deleteRole(req, res) {
  try {
    await roleService.deleteRole(req.params.id);
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function setPermissions(req, res) {
  try {
    const role = await roleService.setRolePermissions(req.params.id, req.body.permissionKeys || []);
    const actorName = req.user?.name || req.user?.firstName || "Admin";
    const actorRole = req.user?.role || "SUPER_ADMIN";
    const count = (req.body.permissionKeys || []).length;
    req.auditAction = "PERMISSION_UPDATE";
    req.auditModule = "ROLES_PERMISSIONS";
    req.auditEntityId = String(req.params.id);
    req.auditDescription = `${actorName} (${actorRole}) updated permissions for role "${role.name}" (${count} permission${count === 1 ? "" : "s"} assigned)`;
    req.auditDetails = {
      roleId: role.id,
      roleName: role.name,
      permissionCount: count,
      grantedPermissions: req.body.permissionKeys || [],
    };
    res.json(role);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function assignToEmployee(req, res) {
  try {
    const employee = await roleService.assignRoleToEmployee(req.params.id, req.body.employeeId);
    const actorName = req.user?.name || req.user?.firstName || "Admin";
    const actorRole = req.user?.role || "SUPER_ADMIN";
    const targetName = `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || employee.email;
    const roleName = employee.role?.name || employee.role;
    req.auditAction = "ROLE_ASSIGNMENT";
    req.auditModule = "ROLES_PERMISSIONS";
    req.auditEntityId = String(employee.id);
    req.auditDescription = `${actorName} (${actorRole}) assigned role "${roleName}" to ${targetName} (Staff ID: ${employee.staffId || "N/A"})`;
    req.auditDetails = {
      targetEmployee: {
        id: employee.id,
        staffId: employee.staffId,
        name: targetName,
        email: employee.email,
        assignedRole: roleName,
      },
    };
    res.json(employee);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function assignToBoardMember(req, res) {
  try {
    const boardMember = await roleService.assignRoleToBoardMember(req.params.id, req.body.boardMemberId);
    const actorName = req.user?.name || req.user?.firstName || "Admin";
    const actorRole = req.user?.role || "SUPER_ADMIN";
    const roleName = boardMember.role?.name || boardMember.role;
    req.auditAction = "ROLE_ASSIGNMENT";
    req.auditModule = "ROLES_PERMISSIONS";
    req.auditEntityId = String(boardMember.id);
    req.auditDescription = `${actorName} (${actorRole}) assigned board role "${roleName}" to ${boardMember.name}`;
    req.auditDetails = {
      targetBoardMember: {
        id: boardMember.id,
        name: boardMember.name,
        email: boardMember.email,
        assignedRole: roleName,
      },
    };
    res.json(boardMember);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function createPermission(req, res) {
  try {
    const permission = await roleService.createPermission(req.body);
    res.status(201).json(permission);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listPermissions(req, res) {
  try {
    const permissions = await roleService.listPermissions();
    res.json(permissions);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  createRole,
  listRoles,
  getRole,
  updateRole,
  deleteRole,
  setPermissions,
  assignToEmployee,
  assignToBoardMember,
  createPermission,
  listPermissions,
};