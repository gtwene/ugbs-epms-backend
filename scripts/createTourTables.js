const prisma = require("../config/prisma");

async function main() {
  console.log("Checking and creating Tour tables...");

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`TourFleetVehicle\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(191) NOT NULL,
      \`vehicleType\` VARCHAR(191) NOT NULL,
      \`plateNumber\` VARCHAR(191) NOT NULL,
      \`capacity\` INT NOT NULL DEFAULT 15,
      \`isInternal\` BOOLEAN NOT NULL DEFAULT true,
      \`imageUrl\` TEXT NULL,
      \`isAvailable\` BOOLEAN NOT NULL DEFAULT true,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      UNIQUE INDEX \`TourFleetVehicle_plateNumber_key\`(\`plateNumber\`)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  console.log("TourFleetVehicle table ensured.");

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`TourBooking\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`bookingRef\` VARCHAR(191) NOT NULL,
      \`tourType\` ENUM('ACCRA_BY_NIGHT', 'CITY_TOUR', 'ASSIN_MANSO', 'ODA_BIG_TREE', 'FPMS_RENTAL', 'FPMS_OUTSOURCED', 'CUSTOM') NOT NULL DEFAULT 'ACCRA_BY_NIGHT',
      \`title\` VARCHAR(191) NOT NULL,
      \`officeLocation\` VARCHAR(191) NOT NULL DEFAULT 'GTDC HQ',
      \`dates\` JSON NOT NULL,
      \`startDate\` DATETIME(3) NULL,
      \`endDate\` DATETIME(3) NULL,
      \`maleCount\` INT NOT NULL DEFAULT 0,
      \`femaleCount\` INT NOT NULL DEFAULT 0,
      \`kidsCount\` INT NOT NULL DEFAULT 0,
      \`touristType\` VARCHAR(191) NOT NULL DEFAULT 'Domestic',
      \`countryOfOrigin\` VARCHAR(191) NULL,
      \`totalPax\` INT NOT NULL DEFAULT 0,
      \`pricePerPerson\` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
      \`totalAmount\` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
      \`amountPaid\` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
      \`paymentStatus\` ENUM('PENDING', 'PARTIAL', 'PAID') NOT NULL DEFAULT 'PENDING',
      \`paymentMethod\` VARCHAR(191) NULL,
      \`isFPMS\` BOOLEAN NOT NULL DEFAULT false,
      \`isOutsourced\` BOOLEAN NOT NULL DEFAULT false,
      \`vehicleType\` VARCHAR(191) NULL,
      \`vehicleReg\` VARCHAR(191) NULL,
      \`vehicleImageUrl\` TEXT NULL,
      \`driverName\` VARCHAR(191) NULL,
      \`driverPhone\` VARCHAR(191) NULL,
      \`driverEmployeeId\` INT NULL,
      \`driverImageUrl\` TEXT NULL,
      \`vendorName\` VARCHAR(191) NULL,
      \`status\` ENUM('DRAFT', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'CONFIRMED',
      \`notes\` TEXT NULL,
      \`createdById\` INT NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      UNIQUE INDEX \`TourBooking_bookingRef_key\`(\`bookingRef\`),
      INDEX \`TourBooking_tourType_idx\`(\`tourType\`),
      INDEX \`TourBooking_status_idx\`(\`status\`),
      INDEX \`TourBooking_officeLocation_idx\`(\`officeLocation\`),
      INDEX \`TourBooking_startDate_idx\`(\`startDate\`),
      CONSTRAINT \`TourBooking_driverEmployeeId_fkey\` FOREIGN KEY (\`driverEmployeeId\`) REFERENCES \`Employee\`(\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT \`TourBooking_createdById_fkey\` FOREIGN KEY (\`createdById\`)\ REFERENCES \`Employee\`(\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  console.log("TourBooking table ensured.");

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS \`TourItineraryItem\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`tourBookingId\` INT NOT NULL,
      \`stopOrder\` INT NOT NULL DEFAULT 1,
      \`region\` VARCHAR(191) NOT NULL,
      \`district\` VARCHAR(191) NULL,
      \`placeName\` VARCHAR(191) NOT NULL,
      \`notes\` TEXT NULL,
      \`timeSchedule\` VARCHAR(191) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      INDEX \`TourItineraryItem_tourBookingId_idx\`(\`tourBookingId\`),
      CONSTRAINT \`TourItineraryItem_tourBookingId_fkey\` FOREIGN KEY (\`tourBookingId\`) REFERENCES \`TourBooking\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);

  console.log("TourItineraryItem table ensured.");

  // Seed default GTDC vehicles if catalog is empty
  const vehicleCount = await prisma.tourFleetVehicle.count();
  if (vehicleCount === 0) {
    await prisma.tourFleetVehicle.createMany({
      data: [
        {
          name: "GTDC Executive Coaster 1",
          vehicleType: "Toyota Coaster (30-Seater)",
          plateNumber: "GW 4920 - 24",
          capacity: 30,
          isInternal: true,
          imageUrl: "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800&auto=format&fit=crop&q=80",
          isAvailable: true,
        },
        {
          name: "GTDC VIP Coaster 2",
          vehicleType: "Toyota Coaster (28-Seater Luxury)",
          plateNumber: "GV 3108 - 23",
          capacity: 28,
          isInternal: true,
          imageUrl: "https://images.unsplash.com/photo-1570125909232-eb263c188f7e?w=800&auto=format&fit=crop&q=80",
          isAvailable: true,
        },
        {
          name: "GTDC HiAce Safari Minibus",
          vehicleType: "Toyota HiAce (15-Seater)",
          plateNumber: "GE 8812 - 24",
          capacity: 15,
          isInternal: true,
          imageUrl: "https://images.unsplash.com/photo-1563720223185-11003d516935?w=800&auto=format&fit=crop&q=80",
          isAvailable: true,
        },
        {
          name: "GTDC Expedition Prado 4x4",
          vehicleType: "Toyota Land Cruiser Prado",
          plateNumber: "GW 1002 - 25",
          capacity: 7,
          isInternal: true,
          imageUrl: "https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?w=800&auto=format&fit=crop&q=80",
          isAvailable: true,
        },
      ],
    });
    console.log("Seeded initial GTDC fleet vehicles.");
  }

  // Ensure permission exists for Workbench
  const permKey = "nav.workbench.view";
  const existingPerm = await prisma.permission.findUnique({ where: { key: permKey } });
  if (!existingPerm) {
    await prisma.permission.create({
      data: {
        key: permKey,
        description: "Access the Tours & Fleet Workbench",
      },
    });
    console.log(`Created permission: ${permKey}`);
  }

  console.log("Tour tables and initial data setup successfully completed!");
}

main()
  .catch((e) => {
    console.error("Migration script error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
