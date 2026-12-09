module.exports = {
    testEnvironment: "node",
    roots: ["<rootDir>/test"],
    moduleNameMapper: { "\\.less$": "<rootDir>/test/styleStub.js" },
    transformIgnorePatterns: ["/node_modules/(?!powerbi-visuals-utils-formattingmodel)"],
    transform: {
        "^.+\\.ts$": ["ts-jest", { tsconfig: "test/tsconfig.json" }],
        "^.+\\.js$": ["ts-jest", { tsconfig: { allowJs: true, esModuleInterop: true } }]
    }
};
