const mongoose = require("mongoose");

const studentSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Name is required"],
            trim: true,
            minlength: [2, "Name must be at least 2 characters"],
            maxlength: [80, "Name must be at most 80 characters"],
        },
        age: {
            type: Number,
            required: [true, "Age is required"],
            min: [1, "Age must be at least 1"],
            max: [120, "Age must be at most 120"],
            validate: {
                validator: Number.isInteger,
                message: "Age must be a whole number",
            },
        },
        grade: {
            type: String,
            required: [true, "Grade is required"],
            trim: true,
            minlength: [1, "Grade cannot be empty"],
            maxlength: [30, "Grade must be at most 30 characters"],
        },
    },
    { timestamps: true }
);

// Indexes for the list endpoint: name search/sort, grade filter and
// "recently created" ordering.
studentSchema.index({ name: 1 });
studentSchema.index({ grade: 1 });
studentSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Student", studentSchema);
