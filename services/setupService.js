const prisma = require("../config/prisma");

async function createDepartment({ name }) {
  return prisma.department.create({ data: { name } });
}

async function listDepartments() {
  return prisma.department.findMany({ orderBy: { name: "asc" } });
}

async function createOfficeLocation({ name, latitude, longitude, radiusMeters }) {
  return prisma.officeLocation.create({
    data: {
      name,
      latitude: Number(latitude),
      longitude: Number(longitude),
      radiusMeters: radiusMeters ? Number(radiusMeters) : undefined,
    },
  });
}

async function listOfficeLocations() {
  return prisma.officeLocation.findMany({ orderBy: { name: "asc" } });
}

async function updateOfficeLocation(id, { name, latitude, longitude, radiusMeters }) {
  const data = {};
  if (name !== undefined) data.name = name;
  if (latitude !== undefined) data.latitude = Number(latitude);
  if (longitude !== undefined) data.longitude = Number(longitude);
  if (radiusMeters !== undefined) data.radiusMeters = Number(radiusMeters);

  return prisma.officeLocation.update({
    where: { id: Number(id) },
    data,
  });
}

async function deleteOfficeLocation(id) {
  const linked = await prisma.attendance.count({ where: { officeLocationId: Number(id) } });
  if (linked > 0) {
    throw new Error(`Cannot delete office location because ${linked} attendance records are linked to it.`);
  }
  return prisma.officeLocation.delete({ where: { id: Number(id) } });
}

module.exports = {
  createDepartment,
  listDepartments,
  createOfficeLocation,
  listOfficeLocations,
  updateOfficeLocation,
  deleteOfficeLocation,
};
