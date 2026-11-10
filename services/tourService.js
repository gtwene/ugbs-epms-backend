const prisma = require("../config/prisma");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");

/**
 * Generate a friendly booking reference like TR-2026-0042
 */
async function generateBookingRef() {
  const year = new Date().getFullYear();
  const count = await prisma.tourBooking.count();
  const seq = String(count + 1).padStart(4, "0");
  return `TR-${year}-${seq}`;
}

/**
 * List tour bookings with optional search and filters
 */
async function listBookings({ search, tourType, officeLocation, status } = {}) {
  const where = {};

  if (tourType) {
    where.tourType = tourType;
  }
  if (officeLocation) {
    where.officeLocation = officeLocation;
  }
  if (status) {
    where.status = status;
  }

  if (search && search.trim()) {
    const q = search.trim();
    where.OR = [
      { bookingRef: { contains: q } },
      { title: { contains: q } },
      { driverName: { contains: q } },
      { vehicleReg: { contains: q } },
      { vehicleType: { contains: q } },
      { notes: { contains: q } },
      {
        itineraryItems: {
          some: {
            OR: [
              { placeName: { contains: q } },
              { region: { contains: q } },
              { district: { contains: q } },
            ],
          },
        },
      },
    ];
  }

  return prisma.tourBooking.findMany({
    where,
    include: {
      itineraryItems: {
        orderBy: { stopOrder: "asc" },
      },
      driverEmployee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          staffId: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          staffId: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Get single booking by ID
 */
async function getBookingById(id) {
  const booking = await prisma.tourBooking.findUnique({
    where: { id: Number(id) },
    include: {
      itineraryItems: {
        orderBy: { stopOrder: "asc" },
      },
      driverEmployee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          staffId: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          staffId: true,
        },
      },
    },
  });

  if (!booking) {
    throw new Error("Tour booking not found");
  }
  return booking;
}

/**
 * Create a new tour booking with itinerary items
 */
async function createBooking(data, userId) {
  const bookingRef = await generateBookingRef();

  const maleCount = Number(data.maleCount) || 0;
  const femaleCount = Number(data.femaleCount) || 0;
  const kidsCount = Number(data.kidsCount) || 0;
  const totalPax = maleCount + femaleCount + kidsCount;

  const pricePerPerson = Number(data.pricePerPerson) || 0;
  const subtotal = totalPax * pricePerPerson;

  // Discount processing
  const hasDiscount = !!data.hasDiscount;
  const discountScope = data.discountScope || "All";
  const discountType = data.discountType === "FIXED" ? "FIXED" : "PERCENT";
  const discountValue = Number(data.discountValue) || 0;

  let discountAmount = 0;
  if (hasDiscount && discountValue > 0) {
    if (discountType === "PERCENT") {
      discountAmount = (subtotal * discountValue) / 100;
    } else {
      discountAmount = discountValue;
    }
  }
  discountAmount = Math.min(subtotal, Math.max(0, discountAmount));

  let totalAmount = Number(data.totalAmount);
  if (isNaN(totalAmount) || totalAmount < 0 || (data.totalAmount === undefined && pricePerPerson > 0)) {
    totalAmount = Math.max(0, subtotal - discountAmount);
  }
  const amountPaid = Number(data.amountPaid) || 0;

  let paymentStatus = data.paymentStatus || "PENDING";
  if (amountPaid >= totalAmount && totalAmount > 0) {
    paymentStatus = "PAID";
  } else if (amountPaid > 0 && amountPaid < totalAmount) {
    paymentStatus = "PARTIAL";
  }

  // Dates parsing
  let datesArray = [];
  if (Array.isArray(data.dates)) {
    datesArray = data.dates;
  } else if (typeof data.dates === "string") {
    try {
      datesArray = JSON.parse(data.dates);
    } catch {
      datesArray = [data.dates];
    }
  }

  const sortedDates = [...datesArray].sort();
  const startDate = sortedDates[0] ? new Date(sortedDates[0]) : null;
  const endDate = sortedDates[sortedDates.length - 1]
    ? new Date(sortedDates[sortedDates.length - 1])
    : startDate;

  // Itinerary items processing
  const rawItinerary = Array.isArray(data.itineraryItems) ? data.itineraryItems : [];
  const itineraryCreates = rawItinerary
    .filter((item) => item.placeName || item.region)
    .map((item, idx) => ({
      stopOrder: item.stopOrder || idx + 1,
      region: item.region || "Greater Accra",
      district: item.district || null,
      placeName: item.placeName || "Unspecified Stop",
      notes: item.notes || null,
      timeSchedule: item.timeSchedule || null,
    }));

  return prisma.tourBooking.create({
    data: {
      bookingRef,
      tourType: data.tourType || "ACCRA_BY_NIGHT",
      title: data.title || `${data.tourType || "Tour"} - ${bookingRef}`,
      officeLocation: data.officeLocation || "UGBS HQ",
      dates: datesArray,
      startDate,
      endDate,
      maleCount,
      femaleCount,
      kidsCount,
      totalPax,
      touristType: data.touristType || "Domestic",
      countryOfOrigin: data.countryOfOrigin || null,
      pricePerPerson,
      totalAmount,
      amountPaid,
      hasDiscount,
      discountScope,
      discountType,
      discountValue,
      discountAmount,
      paymentStatus,
      paymentMethod: data.paymentMethod || null,
      isFPMS: !!data.isFPMS || data.tourType === "FPMS_RENTAL" || data.tourType === "FPMS_OUTSOURCED",
      isOutsourced: !!data.isOutsourced || data.tourType === "FPMS_OUTSOURCED",
      vehicleType: data.vehicleType || null,
      vehicleReg: data.vehicleReg || null,
      vehicleImageUrl: data.vehicleImageUrl || null,
      driverName: data.driverName || null,
      driverPhone: data.driverPhone || null,
      driverEmployeeId: data.driverEmployeeId ? Number(data.driverEmployeeId) : null,
      driverImageUrl: data.driverImageUrl || null,
      vendorName: data.vendorName || null,
      status: data.status || "CONFIRMED",
      notes: data.notes || null,
      createdById: userId ? Number(userId) : null,
      itineraryItems: {
        create: itineraryCreates,
      },
    },
    include: {
      itineraryItems: {
        orderBy: { stopOrder: "asc" },
      },
      driverEmployee: true,
      createdBy: true,
    },
  });
}

/**
 * Update an existing tour booking
 */
async function updateBooking(id, data) {
  const existing = await getBookingById(id);

  const maleCount = data.maleCount !== undefined ? Number(data.maleCount) : existing.maleCount;
  const femaleCount = data.femaleCount !== undefined ? Number(data.femaleCount) : existing.femaleCount;
  const kidsCount = data.kidsCount !== undefined ? Number(data.kidsCount) : existing.kidsCount;
  const totalPax = maleCount + femaleCount + kidsCount;

  const pricePerPerson =
    data.pricePerPerson !== undefined ? Number(data.pricePerPerson) : Number(existing.pricePerPerson);
  const subtotal = totalPax * pricePerPerson;

  const hasDiscount =
    data.hasDiscount !== undefined ? !!data.hasDiscount : !!existing.hasDiscount;
  const discountScope =
    data.discountScope !== undefined ? data.discountScope : existing.discountScope || "All";
  const discountType =
    data.discountType !== undefined
      ? data.discountType === "FIXED"
        ? "FIXED"
        : "PERCENT"
      : existing.discountType || "PERCENT";
  const discountValue =
    data.discountValue !== undefined ? Number(data.discountValue) : Number(existing.discountValue || 0);

  let discountAmount = 0;
  if (hasDiscount && discountValue > 0) {
    if (discountType === "PERCENT") {
      discountAmount = (subtotal * discountValue) / 100;
    } else {
      discountAmount = discountValue;
    }
  }
  discountAmount = Math.min(subtotal, Math.max(0, discountAmount));

  let totalAmount =
    data.totalAmount !== undefined ? Number(data.totalAmount) : Number(existing.totalAmount);
  if (data.totalAmount === undefined && (data.pricePerPerson !== undefined || data.hasDiscount !== undefined || data.discountValue !== undefined)) {
    totalAmount = Math.max(0, subtotal - discountAmount);
  }
  const amountPaid = data.amountPaid !== undefined ? Number(data.amountPaid) : Number(existing.amountPaid);

  let paymentStatus = data.paymentStatus || existing.paymentStatus;
  if (amountPaid >= totalAmount && totalAmount > 0) {
    paymentStatus = "PAID";
  } else if (amountPaid > 0 && amountPaid < totalAmount) {
    paymentStatus = "PARTIAL";
  }

  let datesArray = existing.dates;
  if (data.dates !== undefined) {
    if (Array.isArray(data.dates)) {
      datesArray = data.dates;
    } else if (typeof data.dates === "string") {
      try {
        datesArray = JSON.parse(data.dates);
      } catch {
        datesArray = [data.dates];
      }
    }
  }

  let startDate = existing.startDate;
  let endDate = existing.endDate;
  if (Array.isArray(datesArray) && datesArray.length > 0) {
    const sorted = [...datesArray].sort();
    startDate = new Date(sorted[0]);
    endDate = new Date(sorted[sorted.length - 1]);
  }

  // Update booking record
  const updated = await prisma.tourBooking.update({
    where: { id: Number(id) },
    data: {
      tourType: data.tourType !== undefined ? data.tourType : existing.tourType,
      title: data.title !== undefined ? data.title : existing.title,
      officeLocation: data.officeLocation !== undefined ? data.officeLocation : existing.officeLocation,
      dates: datesArray,
      startDate,
      endDate,
      maleCount,
      femaleCount,
      kidsCount,
      totalPax,
      touristType: data.touristType !== undefined ? data.touristType : existing.touristType,
      countryOfOrigin: data.countryOfOrigin !== undefined ? data.countryOfOrigin : existing.countryOfOrigin,
      pricePerPerson,
      totalAmount,
      amountPaid,
      hasDiscount,
      discountScope,
      discountType,
      discountValue,
      discountAmount,
      paymentStatus,
      paymentMethod: data.paymentMethod !== undefined ? data.paymentMethod : existing.paymentMethod,
      isFPMS: data.isFPMS !== undefined ? !!data.isFPMS : existing.isFPMS,
      isOutsourced: data.isOutsourced !== undefined ? !!data.isOutsourced : existing.isOutsourced,
      vehicleType: data.vehicleType !== undefined ? data.vehicleType : existing.vehicleType,
      vehicleReg: data.vehicleReg !== undefined ? data.vehicleReg : existing.vehicleReg,
      vehicleImageUrl: data.vehicleImageUrl !== undefined ? data.vehicleImageUrl : existing.vehicleImageUrl,
      driverName: data.driverName !== undefined ? data.driverName : existing.driverName,
      driverPhone: data.driverPhone !== undefined ? data.driverPhone : existing.driverPhone,
      driverEmployeeId:
        data.driverEmployeeId !== undefined
          ? data.driverEmployeeId
            ? Number(data.driverEmployeeId)
            : null
          : existing.driverEmployeeId,
      driverImageUrl: data.driverImageUrl !== undefined ? data.driverImageUrl : existing.driverImageUrl,
      vendorName: data.vendorName !== undefined ? data.vendorName : existing.vendorName,
      status: data.status !== undefined ? data.status : existing.status,
      notes: data.notes !== undefined ? data.notes : existing.notes,
    },
  });

  // If itineraryItems provided, replace them
  if (Array.isArray(data.itineraryItems)) {
    await prisma.tourItineraryItem.deleteMany({
      where: { tourBookingId: Number(id) },
    });

    const newItems = data.itineraryItems
      .filter((item) => item.placeName || item.region)
      .map((item, idx) => ({
        tourBookingId: Number(id),
        stopOrder: item.stopOrder || idx + 1,
        region: item.region || "Greater Accra",
        district: item.district || null,
        placeName: item.placeName || "Unspecified Stop",
        notes: item.notes || null,
        timeSchedule: item.timeSchedule || null,
      }));

    if (newItems.length > 0) {
      await prisma.tourItineraryItem.createMany({
        data: newItems,
      });
    }
  }

  return getBookingById(id);
}

/**
 * Delete a tour booking
 */
async function deleteBooking(id) {
  return prisma.tourBooking.delete({
    where: { id: Number(id) },
  });
}

/**
 * Fetch available fleet vehicles and driver employees
 */
async function getFleetAndDrivers() {
  const vehicles = await prisma.tourFleetVehicle.findMany({
    orderBy: { name: "asc" },
  });

  const employees = await prisma.employee.findMany({
    where: { active: true },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      staffId: true,
      department: { select: { name: true } },
      role: true,
    },
    orderBy: { firstName: "asc" },
  });

  return {
    vehicles,
    employees,
    officeLocations: ["UGBS HQ", "UGBS campus", "Assin Manso", "Oda Big Tree"],
  };
}

/**
 * Upload driver or vehicle image to Cloudinary
 */
async function uploadMedia(fileBuffer, mimetype, folder = "tours") {
  const result = await uploadBufferToCloudinary(fileBuffer, {
    folder: `ugbs-eppms/${folder}`,
    mimetype,
  });
  return result.secure_url;
}

/**
 * Aggregate tour metrics, demographics, and revenue analytics
 */
async function getTourMetrics() {
  const bookings = await prisma.tourBooking.findMany({
    include: {
      itineraryItems: true,
      driverEmployee: {
        select: { id: true, firstName: true, lastName: true, phone: true, staffId: true },
      },
    },
  });

  const vehicles = await prisma.tourFleetVehicle.findMany();

  const totalBookings = bookings.length;
  let totalPax = 0;
  let totalMale = 0;
  let totalFemale = 0;
  let totalKids = 0;
  let totalRevenue = 0;
  let amountPaid = 0;

  const byTypeMap = {
    ACCRA_BY_NIGHT: { tourType: "ACCRA_BY_NIGHT", label: "AccraByNight", bookings: 0, pax: 0, revenue: 0, paid: 0 },
    CITY_TOUR: { tourType: "CITY_TOUR", label: "City Tour", bookings: 0, pax: 0, revenue: 0, paid: 0 },
    ASSIN_MANSO: { tourType: "ASSIN_MANSO", label: "Assin Manso", bookings: 0, pax: 0, revenue: 0, paid: 0 },
    ODA_BIG_TREE: { tourType: "ODA_BIG_TREE", label: "Oda Big Tree", bookings: 0, pax: 0, revenue: 0, paid: 0 },
    FPMS_RENTAL: { tourType: "FPMS_RENTAL", label: "FPMS Rental", bookings: 0, pax: 0, revenue: 0, paid: 0 },
    FPMS_OUTSOURCED: { tourType: "FPMS_OUTSOURCED", label: "FPMS Outsourced", bookings: 0, pax: 0, revenue: 0, paid: 0 },
    CUSTOM: { tourType: "CUSTOM", label: "Custom Tour", bookings: 0, pax: 0, revenue: 0, paid: 0 },
  };

  const byOfficeMap = {
    "UGBS HQ": { office: "UGBS HQ", bookings: 0, pax: 0, revenue: 0 },
    "UGBS campus": { office: "UGBS campus", bookings: 0, pax: 0, revenue: 0 },
    "Assin Manso": { office: "Assin Manso", bookings: 0, pax: 0, revenue: 0 },
    "Oda Big Tree": { office: "Oda Big Tree", bookings: 0, pax: 0, revenue: 0 },
  };

  const byTouristTypeMap = {
    "Domestic": { type: "Domestic", label: "Domestic", bookings: 0, pax: 0, fill: "#3b2a6e" },
    "Regional (Africa)": { type: "Regional (Africa)", label: "Regional (Africa)", bookings: 0, pax: 0, fill: "#d4a22a" },
    "International": { type: "International", label: "International", bookings: 0, pax: 0, fill: "#2563eb" },
  };

  const countryMap = {};

  const byPaymentMethodMap = {
    "Cash": { method: "Cash", count: 0, amount: 0 },
    "Momo": { method: "Momo", count: 0, amount: 0 },
    "GTM Card": { method: "GTM Card", count: 0, amount: 0 },
    "GTM Momo": { method: "GTM Momo", count: 0, amount: 0 },
    "POS Card": { method: "POS Card", count: 0, amount: 0 },
    "Cheque": { method: "Cheque", count: 0, amount: 0 },
    "Bank Transfer": { method: "Bank Transfer", count: 0, amount: 0 },
  };

  const byPaymentMap = {
    PAID: { status: "PAID", label: "Settled / Paid", count: 0, amount: 0, fill: "#2f7d4f" },
    PARTIAL: { status: "PARTIAL", label: "Partially Paid", count: 0, amount: 0, fill: "#d4a22a" },
    PENDING: { status: "PENDING", label: "Payment Pending", count: 0, amount: 0, fill: "#c9202a" },
  };

  // Month-by-month trend (last 6 months)
  const monthlyMap = {};
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const monthName = d.toLocaleDateString("en-US", { month: "short" });
    monthlyMap[key] = { month: monthName, bookings: 0, revenue: 0, pax: 0 };
  }

  for (const b of bookings) {
    const pax = b.totalPax || ((b.maleCount || 0) + (b.femaleCount || 0) + (b.kidsCount || 0));
    totalPax += pax;
    totalMale += (b.maleCount || 0);
    totalFemale += (b.femaleCount || 0);
    totalKids += (b.kidsCount || 0);

    const rev = Number(b.totalAmount || 0);
    const paid = Number(b.amountPaid || 0);
    totalRevenue += rev;
    amountPaid += paid;

    // By Type
    const typeKey = b.tourType || "CUSTOM";
    if (!byTypeMap[typeKey]) {
      byTypeMap[typeKey] = {
        tourType: typeKey,
        label: typeKey.replace(/_/g, " "),
        bookings: 0,
        pax: 0,
        revenue: 0,
        paid: 0,
      };
    }
    byTypeMap[typeKey].bookings += 1;
    byTypeMap[typeKey].pax += pax;
    byTypeMap[typeKey].revenue += rev;
    byTypeMap[typeKey].paid += paid;

    // By Office
    const off = b.officeLocation || "UGBS HQ";
    if (!byOfficeMap[off]) {
      byOfficeMap[off] = { office: off, bookings: 0, pax: 0, revenue: 0 };
    }
    byOfficeMap[off].bookings += 1;
    byOfficeMap[off].pax += pax;
    byOfficeMap[off].revenue += rev;

    // By Tourist Type
    const tType = b.touristType || "Domestic";
    if (!byTouristTypeMap[tType]) {
      byTouristTypeMap[tType] = { type: tType, label: tType, bookings: 0, pax: 0, fill: "#64748b" };
    }
    byTouristTypeMap[tType].bookings += 1;
    byTouristTypeMap[tType].pax += pax;

    // By Country of Origin
    if (b.countryOfOrigin && b.countryOfOrigin.trim()) {
      const country = b.countryOfOrigin.trim();
      countryMap[country] = (countryMap[country] || 0) + pax;
    }

    // By Payment Status
    const pStatus = b.paymentStatus || "PENDING";
    if (byPaymentMap[pStatus]) {
      byPaymentMap[pStatus].count += 1;
      byPaymentMap[pStatus].amount += rev;
    }

    // By Payment Method
    const pMethod = b.paymentMethod;
    if (pMethod && byPaymentMethodMap[pMethod]) {
      byPaymentMethodMap[pMethod].count += 1;
      byPaymentMethodMap[pMethod].amount += rev;
    }

    // Monthly Trends
    if (b.createdAt) {
      const d = new Date(b.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (monthlyMap[key]) {
        monthlyMap[key].bookings += 1;
        monthlyMap[key].revenue += rev;
        monthlyMap[key].pax += pax;
      }
    }
  }

  const outstandingBalance = Math.max(0, totalRevenue - amountPaid);
  const internalRentals = bookings.filter((b) => b.isFPMS && !b.isOutsourced).length;
  const outsourcedRentals = bookings.filter((b) => b.isOutsourced).length;

  const topCountries = Object.entries(countryMap)
    .map(([country, pax]) => ({ country, pax }))
    .sort((a, b) => b.pax - a.pax);

  return {
    summary: {
      totalBookings,
      totalPax,
      totalMale,
      totalFemale,
      totalKids,
      totalRevenue,
      amountPaid,
      outstandingBalance,
      collectionRate: totalRevenue > 0 ? Math.round((amountPaid / totalRevenue) * 100) : 0,
      totalVehicles: vehicles.length,
      internalRentals,
      outsourcedRentals,
    },
    demographics: [
      { name: "Male", value: totalMale, fill: "#3b2a6e" },
      { name: "Female", value: totalFemale, fill: "#d4a22a" },
      { name: "Kids", value: totalKids, fill: "#2563eb" },
    ],
    byTourType: Object.values(byTypeMap),
    byOffice: Object.values(byOfficeMap),
    byTouristType: Object.values(byTouristTypeMap),
    topCountries,
    byPaymentStatus: Object.values(byPaymentMap),
    byPaymentMethod: Object.values(byPaymentMethodMap),
    monthlyTrends: Object.values(monthlyMap),
  };
}

module.exports = {
  listBookings,
  getBookingById,
  createBooking,
  updateBooking,
  deleteBooking,
  getFleetAndDrivers,
  getTourMetrics,
  uploadMedia,
};

