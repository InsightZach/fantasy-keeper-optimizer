# Fantasy Keeper Simulator

A fantasy football draft optimization and keeper decision tool designed to help maximize your team's projected points under custom scoring systems. This tool simulates possible draft outcomes and recommends optimal keeper combinations using Monte Carlo simulation.

## Features

- **Monte Carlo Draft Simulation**: Simulates thousands of draft scenarios to find optimal keeper combinations
- **Waterfall Keeper Logic**: Implements complex keeper cost rules where multiple keepers "waterfall" to later rounds
- **Market Data Integration**: Uses ADP (Average Draft Position) and ECR (Expert Consensus Rankings) data
- **Custom Scoring**: Supports league-specific scoring with calibrated projections
- **Interactive UI**: Upload CSVs, configure settings, and analyze results in real-time
- **Export Results**: Download keeper recommendations as CSV files

## How It Works

1. **Data Inputs**: Upload player projections, ADP, and ECR data via CSV files
2. **Keeper Configuration**: Define your keeper candidates and prior-year keepers for waterfall logic
3. **Draft Simulation**: The tool simulates drafts using market data and position-aware draft strategy
4. **Optimization**: Analyzes all possible 3-keeper combinations to maximize projected points
5. **Results**: View ranked keeper trios with projected starter points

## Waterfall Keeper Rules

The tool implements complex keeper cost logic:
- Year-over-year (YOY) keepers consume early rounds (Round 1, 2, 3, etc.)
- Other keepers use their draft round from last year
- If rounds conflict, keepers "waterfall" to the next available round

## Getting Started

### Prerequisites
- Node.js 18+ and npm

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/fantasy-keeper-optimizer.git

# Navigate to project directory
cd fantasy-keeper-optimizer

# Install dependencies
npm install

# Start development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the application.

### Usage

1. **Upload Data Files**:
   - Projections CSV with columns: Player, Team, Position, AdjPoints
   - ADP CSV with player rankings
   - ECR CSV with expert consensus rankings

2. **Configure League Settings**:
   - Number of teams and rounds
   - Your draft position
   - Chaos factor for simulation randomness

3. **Enter Keeper Information**:
   - Prior-year keepers (for waterfall logic)
   - Your keeper candidates with positions and draft rounds
   - Other teams' keepers (to exclude from draft pool)

4. **Run Simulation**:
   - Click "Run Sim" to analyze keeper combinations
   - View results ranked by projected starter points
   - Export results to CSV if needed

## Technical Details

- **Frontend**: Next.js 15 with TypeScript and Tailwind CSS
- **Processing**: Client-side CSV parsing and Monte Carlo simulation
- **Algorithm**: Position-aware draft strategy with market-based opponent modeling
- **Performance**: Optimized for fast iterations with configurable simulation count

## Data Format

### Projections CSV
```
Player,Team,Position,AdjPoints
Josh Allen,BUF,QB,956.88
Saquon Barkley,PHI,RB,845.23
...
```

### ADP CSV
```
Rank,Player,Avg Pick
1,*Ja'Marr Chase WR | CIN,1.75
2,*Bijan Robinson RB | ATL,2.56
...
```

## Deploy on Vercel

The easiest way to deploy this app is using the [Vercel Platform](https://vercel.com/new):

1. Push your code to GitHub
2. Connect your repository to Vercel
3. Deploy with automatic builds from your main branch

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/yourusername/fantasy-keeper-optimizer)

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## License

This project is open source and available under the [MIT License](LICENSE).
